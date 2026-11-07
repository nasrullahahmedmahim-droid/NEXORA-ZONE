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
  durationMs: number; compileMs?: number; runMs?: number; provider: string;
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

function makeWorker(): Worker {
  return new Worker(new URL('../workers/codingExecution.worker.ts', import.meta.url), { type: 'module', name: 'nexora-coding-runtime' });
}

function settle(result: CodingResult) {
  if (executionTimer) clearTimeout(executionTimer);
  executionTimer = null;
  activeExecutionId = null;
  const resolve = resolveExecution;
  resolveExecution = null;
  rejectExecution = null;
  onUpdate = null;
  resolve?.(result);
}

export const codingExecutionService = {
  async execute(request: CodingRequest, update?: typeof onUpdate): Promise<CodingResult> {
    if (activeExecutionId) throw new Error('A program is already running. Stop it before starting another.');
    if (!request.source.trim()) throw new Error('Write a program before running it.');
    if (request.source.length > SOURCE_LIMIT) throw new Error('Source code is over the 512 KB safety limit.');
    if ((request.stdin || '').length > 200_000) throw new Error('Custom input is over the 200 KB safety limit.');
    worker ||= makeWorker();
    const id = crypto.randomUUID();
    activeExecutionId = id;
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
          settle({
            status: message.status, stdout: String(message.stdout || '').slice(0, OUTPUT_LIMIT),
            stderr: String(message.stderr || '').slice(0, OUTPUT_LIMIT), diagnostics: String(message.diagnostics || '').slice(0, 8_000),
            durationMs: Number(message.durationMs) || 0,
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
        resolveExecution = null;
        rejectExecution = null;
        onUpdate = null;
        worker?.terminate();
        worker = null;
        executionTimer = null;
        finish?.({ status: 'TIMEOUT', stdout: currentOutput.stdout, stderr: currentOutput.stderr, diagnostics: `Execution exceeded the ${Math.round((request.timeoutMs || 20_000) / 1000)} second time limit and was stopped.`, durationMs: request.timeoutMs || 20_000, provider: request.language === 'python' ? 'Pyodide CPython/WebAssembly' : 'Clang WebAssembly', exitCode: null, outputTruncated: false });
      }, request.timeoutMs || 20_000);
      worker!.postMessage({ type: 'run', id, language: request.language, source: request.source, stdin: request.stdin || '' });
    });
  },

  stop() {
    if (executionTimer) clearTimeout(executionTimer);
    executionTimer = null;
    const reject = rejectExecution;
    const wasRunning = Boolean(activeExecutionId);
    activeExecutionId = null;
    resolveExecution = null;
    rejectExecution = null;
    onUpdate = null;
    if (worker) { worker.terminate(); worker = null; }
    if (wasRunning) reject?.(new Error('Execution stopped. The worker was terminated.'));
  },

  dispose() {
    this.stop();
  }
};

export function normalizeProgramOutput(value: string): string {
  return value.replace(/\r\n/g, '\n').trimEnd();
}
