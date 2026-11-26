import { useCallback, useEffect, useRef, useState } from 'react';
import { PersistentStudyJob, studyJobService } from './api';

export function useStudyJobs(module: PersistentStudyJob['module'], onCompleted?: (job: PersistentStudyJob) => void) {
  const [jobs, setJobs] = useState<PersistentStudyJob[]>([]);
  const [error, setError] = useState('');
  const completed = useRef(new Set<string>());
  const callback = useRef(onCompleted);
  callback.current = onCompleted;

  const refresh = useCallback(async () => {
    try {
      const next = await studyJobService.list(module);
      setJobs(next);
      setError('');
      for (const job of next) {
        if (job.status === 'completed' && !completed.current.has(job.id)) {
          completed.current.add(job.id);
          callback.current?.(job);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Study AI activity could not be retrieved.');
    }
  }, [module]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!jobs.some((job) => job.status === 'queued' || job.status === 'running')) return;
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [jobs, refresh]);

  const retry = async (id: string) => { await studyJobService.retry(id); await refresh(); };
  const cancel = async (id: string) => { await studyJobService.cancel(id); await refresh(); };
  return { jobs, error, refresh, retry, cancel };
}

export function StudyJobActivity({
  jobs, error, retry, cancel
}: {
  jobs: PersistentStudyJob[]; error?: string; retry?: (id: string) => Promise<void>; cancel?: (id: string) => Promise<void>;
}) {
  const visible = jobs.filter((job) => ['queued','running','failed'].includes(job.status)).slice(0, 5);
  if (!visible.length && !error) return null;
  return <section className="rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-xs" aria-live="polite" aria-label="Study AI activity">
    <h3 className="font-bold text-slate-100">Study AI activity</h3>
    {error && <p className="mt-2 text-amber-200">{error}</p>}
    {visible.map((job) => <div key={job.id} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-slate-900 p-2">
      <span className="min-w-32 flex-1 text-slate-200">{job.status === 'failed' ? job.error_detail || 'Generation failed.' : `${job.stage.replace(/_/g, ' ')}${job.progress > 0 ? ` · ${job.progress}%` : ''}`}</span>
      {(job.status === 'queued' || job.status === 'running') && <span className="text-cyan-300">{job.status === 'queued' ? 'Queued' : 'Running'}</span>}
      {job.status === 'failed' && retry && <button onClick={() => void retry(job.id)} className="rounded bg-cyan-600 px-2 py-1 font-semibold text-white">Retry</button>}
      {(job.status === 'queued' || job.status === 'running') && cancel && <button onClick={() => void cancel(job.id)} className="rounded bg-slate-700 px-2 py-1 text-white">{job.status === 'running' ? 'Request cancel' : 'Cancel'}</button>}
    </div>)}
  </section>;
}
