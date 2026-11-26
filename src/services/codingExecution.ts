export type CodingLanguage = 'c' | 'cpp' | 'python';
export type CodingExecutionStatus = 'INITIALIZING' | 'READY' | 'COMPILING' | 'RUNNING' | 'WAITING_FOR_INPUT' | 'COMPLETED' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'TIMEOUT' | 'MEMORY_LIMIT' | 'CANCELLED' | 'UNAVAILABLE';

export interface CodingTestCase { id: string; name: string; stdin: string; expectedOutput: string; }
export interface CodingProject {
  id: string; user_id: string; title: string; language: CodingLanguage; source_code: string;
  stdin: string; test_cases: CodingTestCase[]; created_at: string; updated_at: string;
}
export interface CodingSubmission {
  id: string; project_id: string | null; language: CodingLanguage; status: CodingExecutionStatus;
  stdout: string; stderr: string; diagnostics: string; provider: string; duration_ms: number;
  exit_code: number | null; created_at: string;
}
export interface CodingResult {
  status: CodingExecutionStatus; stdout: string; stderr: string; diagnostics: string;
  durationMs: number; totalMs?: number; compileMs?: number; runMs?: number; provider: string;
  exitCode: number | null; outputTruncated: boolean; memoryBytes?: number;
}
export interface CodingRequest { language: CodingLanguage; source: string; stdin?: string; timeoutMs?: number; }

const OUTPUT_LIMIT = 32_000;
const SOURCE_LIMIT = 512_000;
let worker: Worker | null = null;
let activeExecutionId: string | null = null;
let executionTimer: ReturnType<typeof setTimeout> | null = null;
let resolveExecution: ((result: CodingResult) => void) | null = null;
let rejectExecution: ((error: Error) => void) | null = null;
let onUpdate: ((update: { status?: CodingExecutionStatus; message?: string; progress?: number; output?: { stream: 'stdout' | 'stderr'; text: string } }) => void) | null = null;
let currentOutput = { stdout: '', stderr: '' };
let activeStartedAt = 0;
let activeSignature: string | null = null;
const recentRuns = new Map<string, number>();
const DEV_DIAGNOSTICS = import.meta.env?.DEV === true;

function makeWorker(): Worker {
  return new Worker(new URL('../workers/codingExecution.worker.ts', import.meta.url), { type: 'module', name: 'nexora-coding-runtime' });
}

function settle(result: CodingResult) {
  if (executionTimer) clearTimeout(executionTimer);
  executionTimer = null;
  activeExecutionId = null;
  activeSignature = null;
  const resolve = resolveExecution;
  resolveExecution = null;
  rejectExecution = null;
  onUpdate = null;
  resolve?.(result);
}

export const codingExecutionService = {
  async execute(request: CodingRequest, update?: typeof onUpdate): Promise<CodingResult> {
    if (activeExecutionId) {
      const signature = `${request.language}\0${request.source}\0${request.stdin || ''}`;
      if (signature === activeSignature) {
        if (DEV_DIAGNOSTICS) console.debug('[NEXORA-EXECUTION] duplicate active request suppressed', { language: request.language });
        throw new Error('This program is already running.');
      }
      throw new Error('A program is already running. Stop it before starting another.');
    }
    if (!request.source.trim()) throw new Error('Write a program before running it.');
    if (request.source.length > SOURCE_LIMIT) throw new Error('Source code is over the 512 KB safety limit.');
    if ((request.stdin || '').length > 200_000) throw new Error('Custom input is over the 200 KB safety limit.');
    const signature = `${request.language}\0${request.source}\0${request.stdin || ''}`;
    const now = performance.now();
    for (const [key, started] of recentRuns) if (now - started > 2_000) recentRuns.delete(key);
    if (recentRuns.has(signature)) {
      if (DEV_DIAGNOSTICS) console.debug('[NEXORA-EXECUTION] duplicate request suppressed', { language: request.language });
      throw new Error('This program was just submitted. Wait for it to finish before running it again.');
    }
    const reusedWorker = Boolean(worker);
    worker ||= makeWorker();
    const id = crypto.randomUUID();
    recentRuns.set(signature, now);
    activeExecutionId = id;
    activeSignature = signature;
    activeStartedAt = now;
    if (DEV_DIAGNOSTICS) console.debug('[NEXORA-EXECUTION] submitted', { requestId: id, language: request.language, sourceLength: request.source.length, reusedWorker });
    onUpdate = update || null;
    currentOutput = { stdout: '', stderr: '' };

    return new Promise<CodingResult>((resolve, reject) => {
      resolveExecution = resolve;
      rejectExecution = reject;
      worker!.onmessage = (event: MessageEvent<any>) => {
        const message = event.data;
        if (message.id !== activeExecutionId) return;
        if (message.type === 'status' || message.type === 'progress') {
          onUpdate?.({ status: message.status, message: message.message, progress: message.progress });
        } else if (message.type === 'output') {
          const key = message.stream === 'stderr' ? 'stderr' : 'stdout';
          const remaining = OUTPUT_LIMIT - currentOutput[key].length;
          const text = String(message.text || '').slice(0, Math.max(0, remaining));
          currentOutput[key] += text;
          onUpdate?.({ output: { stream: key, text } });
        } else if (message.type === 'result') {
          if (DEV_DIAGNOSTICS) console.debug('[NEXORA-EXECUTION] completed', { requestId: id, language: request.language, startupAndTotalMs: Math.round(performance.now() - activeStartedAt), compileMs: message.compileMs, runMs: message.runMs, status: message.status });
          settle({
            status: message.status, stdout: String(message.stdout || '').slice(0, OUTPUT_LIMIT),
            stderr: String(message.stderr || '').slice(0, OUTPUT_LIMIT), diagnostics: String(message.diagnostics || '').slice(0, 8_000),
            durationMs: Number(message.durationMs) || 0,
            totalMs: Math.round(performance.now() - activeStartedAt),
            compileMs: Number.isFinite(message.compileMs) ? message.compileMs : undefined,
            runMs: Number.isFinite(message.runMs) ? message.runMs : undefined,
            provider: String(message.provider || 'Browser WebAssembly'),
            exitCode: Number.isInteger(message.exitCode) ? message.exitCode : null,
            outputTruncated: Boolean(message.outputTruncated)
          });
        }
      };
      worker!.onerror = (event) => {
        event.preventDefault();
        rejectExecution?.(new Error(event.message || 'The browser execution worker stopped unexpectedly.'));
        this.stop();
      };
      executionTimer = setTimeout(() => {
        if (activeExecutionId !== id) return;
        const finish = resolveExecution;
        activeExecutionId = null;
        activeSignature = null;
        resolveExecution = null;
        rejectExecution = null;
        onUpdate = null;
        worker?.terminate();
        worker = null;
        recentRuns.delete(signature);
        executionTimer = null;
        finish?.({ status: 'TIMEOUT', stdout: currentOutput.stdout, stderr: currentOutput.stderr, diagnostics: `Runtime startup or execution exceeded its time limit (${Math.round(((request.timeoutMs || 20_000) + 180_000) / 1000)} seconds).`, durationMs: Math.round(performance.now() - activeStartedAt), totalMs: Math.round(performance.now() - activeStartedAt), provider: request.language === 'python' ? 'Pyodide CPython/WebAssembly' : 'Clang WebAssembly', exitCode: null, outputTruncated: false });
      }, (request.timeoutMs || 20_000) + 180_000);
      worker!.postMessage({ type: 'run', id, language: request.language, source: request.source, stdin: request.stdin || '' });
    });
  },

  stop(terminateWorker = false) {
    if (executionTimer) clearTimeout(executionTimer);
    executionTimer = null;
    const reject = rejectExecution;
    const wasRunning = Boolean(activeExecutionId);
    activeExecutionId = null;
    activeSignature = null;
    resolveExecution = null;
    rejectExecution = null;
    onUpdate = null;
    if (terminateWorker && worker) { worker.terminate(); worker = null; }
    for (const [key, started] of recentRuns) if (performance.now() - started < 2_000) recentRuns.delete(key);
    if (wasRunning) reject?.(new Error('Execution stopped. The worker was terminated.'));
  },

  dispose() {
    // Keep this shared worker and its initialized runtime alive across view changes.
    if (activeExecutionId) this.stop(false);
  }
};

export function normalizeProgramOutput(value: string): string {
  return value.replace(/\r\n/g, '\n').trimEnd();
}
