import express, { type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';

export type StudyJobModule = 'notes' | 'flashcards' | 'exam' | 'mistake_drill';
export interface StudyJob {
  id: string; user_id: string; module: StudyJobModule; operation_type: string; idempotency_key: string;
  document_ids: string[]; input_data: Record<string, unknown>; result_data: unknown;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'; stage: string; progress: number;
  retry_count: number; error_detail: string | null; provider?: string; cancel_requested?: boolean;
  created_at: string; started_at?: string; updated_at: string; completed_at?: string;
  lease_expires_at?: string | null;
}
export interface StudyJobContext {
  checkpoint(result: unknown, stage: string, progress: number): Promise<void>;
  isCancelled(): Promise<boolean>;
}
export type StudyJobExecutor = (job: StudyJob, context: StudyJobContext) => Promise<{ result: unknown; provider?: string }>;

const projectUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const router = express.Router();
const workerId = `study-worker-${randomUUID()}`;
const MAX_IN_FLIGHT = Math.max(1, Math.min(3, Number(process.env.STUDY_AI_JOB_CONCURRENCY) || 2));
const MAX_INPUT_BYTES = 768 * 1024;
const running = new Set<string>();
let executor: StudyJobExecutor;
let scanTimer: ReturnType<typeof setInterval> | undefined;

function databaseReady() { return Boolean(projectUrl && anonKey && serviceKey); }

async function db(path: string, init: RequestInit = {}): Promise<any> {
  if (!databaseReady()) throw new Error('Persistent Study AI jobs require the existing Supabase service role configuration.');
  const response = await fetch(`${projectUrl}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', ...init.headers }
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    const error = new Error(`Study AI job storage failed (${response.status})${detail ? `: ${detail}` : ''}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json().catch(() => null);
}

async function userFromRequest(req: Request): Promise<{ id: string } | null> {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !projectUrl || !anonKey) return null;
  const response = await fetch(`${projectUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const user: any = await response.json().catch(() => null);
  return user?.id ? { id: user.id } : null;
}

async function patchClaimedJob(job: StudyJob, changes: Record<string, unknown>) {
  // Every worker write is fenced by its lease. A slow worker whose lease was
  // reclaimed by another instance must never renew or overwrite that job.
  const rows = await db(`study_ai_jobs?id=eq.${encodeURIComponent(job.id)}&user_id=eq.${encodeURIComponent(job.user_id)}&status=eq.running&lease_owner=eq.${encodeURIComponent(workerId)}&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...changes, updated_at: new Date().toISOString() })
  });
  if (!rows?.length) throw new Error('This Study AI job lease expired and was claimed by another worker.');
}

function patchJobConditionally(id: string, userId: string, status: string, changes: Record<string, unknown>) {
  return db(`study_ai_jobs?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}&status=eq.${encodeURIComponent(status)}&select=*`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...changes, updated_at: new Date().toISOString() })
  });
}

async function claim(jobId: string): Promise<StudyJob | undefined> {
  const rows = await db('rpc/claim_study_ai_job', { method: 'POST', body: JSON.stringify({ p_job_id: jobId, p_worker_id: workerId }) });
  return Array.isArray(rows) ? rows[0] : rows;
}

async function runJob(job: StudyJob) {
  const heartbeat = setInterval(() => {
    void patchClaimedJob(job, { lease_expires_at: new Date(Date.now() + 90_000).toISOString() }).catch(() => {});
  }, 25_000);
  heartbeat.unref?.();
  const context: StudyJobContext = {
    checkpoint: async (result, stage, progress) => {
      await patchClaimedJob(job, { result_data: result, stage, progress: Math.max(0, Math.min(99, Math.floor(progress))) });
    },
    isCancelled: async () => {
      const rows = await db(`study_ai_jobs?id=eq.${encodeURIComponent(job.id)}&user_id=eq.${encodeURIComponent(job.user_id)}&select=cancel_requested&limit=1`);
      return Boolean(rows?.[0]?.cancel_requested);
    }
  };
  try {
    const output = await executor(job, context);
    const cancelled = await context.isCancelled();
    await patchClaimedJob(job, cancelled
      ? { status: 'cancelled', stage: 'cancelled', progress: 0, lease_owner: null, lease_expires_at: null, completed_at: new Date().toISOString() }
      : { result_data: output.result, provider: output.provider || null, status: 'completed', stage: 'completed', progress: 100, error_detail: null, lease_owner: null, lease_expires_at: null, completed_at: new Date().toISOString() });
  } catch (error: any) {
    await patchClaimedJob(job, { status: 'failed', stage: 'failed', error_detail: String(error?.message || 'Study AI generation failed.').slice(0, 1000), lease_owner: null, lease_expires_at: null, completed_at: new Date().toISOString() }).catch(() => {});
  } finally {
    clearInterval(heartbeat);
    running.delete(job.id);
  }
}

async function schedule(jobId: string) {
  if (running.size >= MAX_IN_FLIGHT || running.has(jobId)) return;
  running.add(jobId);
  try {
    const job = await claim(jobId);
    if (!job) { running.delete(jobId); return; }
    void runJob(job);
  } catch {
    running.delete(jobId);
  }
}

async function scanQueue() {
  if (!databaseReady() || running.size >= MAX_IN_FLIGHT) return;
  try {
    const capacity = MAX_IN_FLIGHT - running.size;
    const queued = await db(`study_ai_jobs?status=eq.queued&select=id&order=created_at.asc&limit=${capacity}`);
    const expired = capacity > (queued?.length || 0)
      ? await db(`study_ai_jobs?status=eq.running&lease_expires_at=lt.${encodeURIComponent(new Date().toISOString())}&select=id&order=updated_at.asc&limit=${capacity - (queued?.length || 0)}`)
      : [];
    for (const row of [...(queued || []), ...(expired || [])]) void schedule(row.id);
  } catch (error: any) {
    console.error('Study AI job recovery scan failed:', error?.message || 'database error');
  }
}

export function createStudyJobRouter(jobExecutor: StudyJobExecutor) {
  executor = jobExecutor;

  router.post('/', async (req: Request, res: Response) => {
    try {
      const user = await userFromRequest(req);
      if (!user) return res.status(401).json({ error: 'Sign in to create a persistent Study AI job.' });
      if (!databaseReady()) return res.status(503).json({ error: 'Persistent Study AI jobs are not configured on this server.' });
      const { module, input, idempotencyKey } = req.body || {};
      if (!['notes','flashcards','exam','mistake_drill'].includes(module) || !input || typeof input !== 'object' || Array.isArray(input)) return res.status(400).json({ error: 'Study AI job details are invalid.' });
      const safeKey = String(idempotencyKey || '');
      if (!/^[\w-]{8,100}$/.test(safeKey)) return res.status(400).json({ error: 'A valid idempotency key is required.' });
      if (Buffer.byteLength(JSON.stringify(input), 'utf8') > MAX_INPUT_BYTES) return res.status(413).json({ error: 'This study request is too large. Select a smaller source or fewer sections.' });
      const existing = await db(`study_ai_jobs?user_id=eq.${encodeURIComponent(user.id)}&idempotency_key=eq.${encodeURIComponent(safeKey)}&select=*&limit=1`);
      let job: StudyJob | undefined = existing?.[0];
      if (!job) {
        const docIds = Array.isArray((input as any).sourceDocumentIds) ? (input as any).sourceDocumentIds.filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) : [];
        const inserted = await db('study_ai_jobs', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ user_id: user.id, module, operation_type: module, idempotency_key: safeKey, document_ids: docIds, input_data: input, status: 'queued', stage: 'queued', progress: 0 }) });
        job = inserted?.[0];
      }
      if (!job) return res.status(503).json({ error: 'The Study AI job could not be stored.' });
      void schedule(job.id);
      return res.status(job.status === 'completed' ? 200 : 202).json({ jobId: job.id, status: job.status });
    } catch (error: any) {
      return res.status(error?.status || 503).json({ error: error?.message || 'The Study AI job could not be created.' });
    }
  });

  router.get('/', async (req: Request, res: Response) => {
    try {
      const user = await userFromRequest(req);
      if (!user) return res.status(401).json({ error: 'Sign in to retrieve Study AI jobs.' });
      const module = typeof req.query.module === 'string' ? req.query.module : '';
      const filter = ['notes','flashcards','exam','mistake_drill'].includes(module) ? `&module=eq.${module}` : '';
      const jobs = await db(`study_ai_jobs?user_id=eq.${encodeURIComponent(user.id)}&select=id,module,operation_type,status,stage,progress,retry_count,error_detail,provider,result_data,input_data,document_ids,created_at,started_at,updated_at,completed_at,idempotency_key${filter}&order=created_at.desc&limit=30`);
      return res.json({ jobs: jobs || [] });
    } catch (error: any) { return res.status(error?.status || 503).json({ error: error?.message || 'Study AI jobs could not be retrieved.' }); }
  });

  router.get('/:id', async (req: Request, res: Response) => {
    try {
      const user = await userFromRequest(req);
      if (!user) return res.status(401).json({ error: 'Sign in to retrieve this Study AI job.' });
      const rows = await db(`study_ai_jobs?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&select=id,module,operation_type,status,stage,progress,retry_count,error_detail,provider,result_data,input_data,document_ids,created_at,started_at,updated_at,completed_at,idempotency_key&limit=1`);
      if (!rows?.[0]) return res.status(404).json({ error: 'Study AI job was not found.' });
      return res.json({ job: rows[0] });
    } catch (error: any) { return res.status(error?.status || 503).json({ error: error?.message || 'Study AI job could not be retrieved.' }); }
  });

  router.post('/:id/cancel', async (req: Request, res: Response) => {
    try {
      const user = await userFromRequest(req);
      if (!user) return res.status(401).json({ error: 'Sign in to cancel this Study AI job.' });
      const existing = await db(`study_ai_jobs?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&select=id,status&limit=1`);
      if (!existing?.[0]) return res.status(404).json({ error: 'Study AI job was not found.' });
      if (!['queued', 'running'].includes(existing[0].status)) return res.status(409).json({ error: 'Only an active Study AI job can be cancelled.' });
      const rows = await db(`study_ai_jobs?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&status=eq.${encodeURIComponent(existing[0].status)}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(existing[0].status === 'queued'
        ? { status: 'cancelled', stage: 'cancelled', cancel_requested: true, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        : { cancel_requested: true, updated_at: new Date().toISOString() }) });
      if (!rows?.[0]) return res.status(409).json({ error: 'The job changed state before cancellation could be recorded. Refresh and try again.' });
      return res.json({ job: rows[0] });
    } catch (error: any) { return res.status(error?.status || 503).json({ error: error?.message || 'Study AI job could not be cancelled.' }); }
  });

  router.post('/:id/retry', async (req: Request, res: Response) => {
    try {
      const user = await userFromRequest(req);
      if (!user) return res.status(401).json({ error: 'Sign in to retry this Study AI job.' });
      const current = await db(`study_ai_jobs?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&status=eq.failed&select=retry_count&limit=1`);
      if (!current?.[0]) return res.status(409).json({ error: 'Only a failed Study AI job can be retried.' });
      const rows = await patchJobConditionally(String(req.params.id), user.id, 'failed', { status: 'queued', stage: 'queued', progress: 0, error_detail: null, retry_count: Number(current[0].retry_count || 0) + 1, completed_at: null, cancel_requested: false, lease_owner: null, lease_expires_at: null });
      if (!rows?.[0]) return res.status(409).json({ error: 'Only a failed Study AI job can be retried.' });
      void schedule(rows[0].id);
      return res.status(202).json({ jobId: rows[0].id, status: 'queued' });
    } catch (error: any) { return res.status(error?.status || 503).json({ error: error?.message || 'Study AI job could not be retried.' }); }
  });
  return router;
}

export function startStudyJobWorker() {
  if (scanTimer) return;
  scanTimer = setInterval(() => void scanQueue(), 3_000);
  scanTimer.unref?.();
  void scanQueue();
}
