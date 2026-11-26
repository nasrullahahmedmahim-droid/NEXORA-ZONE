import type { CodingLanguage } from '../services/codingExecution';

type RunMessage = { type: 'run'; id: string; language: CodingLanguage; source: string; stdin: string };
type WorkerCommand = RunMessage | { type: 'dispose' };
const workerScope = self as unknown as { location: Location; postMessage: (message: unknown) => void; onmessage: ((event: MessageEvent<WorkerCommand>) => void) | null; close: () => void };
// The normal WASI compiler path does not use shared memory. The upstream package performs an unconditional type check, so provide the non-shared ArrayBuffer constructor where SharedArrayBuffer is unavailable.
if (typeof SharedArrayBuffer === 'undefined') (self as any).SharedArrayBuffer = ArrayBuffer;
const OUTPUT_LIMIT = 32_000;
let pyodidePromise: Promise<any> | null = null;
let cCompilerPromise: Promise<any> | null = null;
let cppCompilerPromise: Promise<any> | null = null;

function send(id: string, payload: Record<string, unknown>) {
  workerScope.postMessage({ id, ...payload });
}

function diagnosticsEnabled() {
  return typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
}

function loadPython(id: string) {
  if (!pyodidePromise) {
    const loadStarted = performance.now();
    send(id, { type: 'status', status: 'INITIALIZING', message: 'Loading browser Python runtime…' });
    const moduleUrl = new URL('/vendor/coding-runtimes/pyodide/pyodide.mjs', self.location.origin).href;
    pyodidePromise = import(/* @vite-ignore */ moduleUrl).then(({ loadPyodide }) => loadPyodide({
      indexURL: new URL('/vendor/coding-runtimes/pyodide/', self.location.origin).href
    })).then((runtime) => {
      if (diagnosticsEnabled()) console.debug('[NEXORA-EXECUTION] Python runtime initialized', { startupMs: Math.round(performance.now() - loadStarted) });
      return runtime;
    }).catch((error) => {
      pyodidePromise = null;
      throw error;
    });
  }
  return pyodidePromise;
}

function loadClang(language: 'c' | 'cpp', id: string) {
  const current = language === 'c' ? cCompilerPromise : cppCompilerPromise;
  if (current) return current;
  const loadStarted = performance.now();
  send(id, { type: 'status', status: 'INITIALIZING', message: 'Loading the Clang WebAssembly toolchain on first use…' });
  const promise = import('@live-codes/clang-wasm').then(({ createCompiler }) => createCompiler(language, {
    baseUrl: new URL('/vendor/coding-runtimes/clang/', self.location.origin),
    std: language === 'c' ? 'gnu11' : 'gnu++17',
    onProgress: (progress: number) => send(id, {
      type: 'progress',
      progress: Math.max(0, Math.min(1, progress)),
      message: `Preparing compiler assets (${Math.round(progress * 100)}%)…`
    })
  })).then((compiler) => {
    if (diagnosticsEnabled()) console.debug('[NEXORA-EXECUTION] Clang runtime initialized', { language, startupMs: Math.round(performance.now() - loadStarted) });
    return compiler;
  }).catch((error) => {
    if (language === 'c') cCompilerPromise = null;
    else cppCompilerPromise = null;
    throw error;
  });
  if (language === 'c') cCompilerPromise = promise;
  else cppCompilerPromise = promise;
  return promise;
}

async function runPython(id: string, source: string, stdin: string) {
  const pyodide = await loadPython(id);
  send(id, { type: 'status', status: 'RUNNING', message: 'Running CPython in a browser worker…' });
  let outputBytes = 0;
  let stdout = '';
  let stderr = '';
  let outputTruncated = false;
  const append = (which: 'stdout' | 'stderr', text: string) => {
    const remaining = OUTPUT_LIMIT - outputBytes;
    if (remaining <= 0) { outputTruncated = true; return; }
    const part = text.slice(0, remaining);
    outputBytes += part.length;
    if (which === 'stdout') stdout += part;
    else stderr += part;
    if (part.length) send(id, { type: 'output', stream: which, text: part });
    if (part.length < text.length) outputTruncated = true;
  };
  const input = new TextEncoder().encode(stdin);
  let inputIndex = 0;
  pyodide.setStdout({ batched: (text: string) => append('stdout', text) });
  pyodide.setStderr({ batched: (text: string) => append('stderr', text) });
  pyodide.setStdin({ stdin: () => inputIndex < input.length ? input[inputIndex++] : null, isatty: false, autoEOF: true });
  const namespace = pyodide.runPython('dict()');
  const started = performance.now();
  try {
    await pyodide.runPythonAsync(source, { globals: namespace });
    const durationMs = Math.round(performance.now() - started);
    send(id, { type: 'result', status: 'COMPLETED', stdout, stderr, diagnostics: '', durationMs, runMs: durationMs, provider: 'Pyodide CPython/WebAssembly', exitCode: 0, outputTruncated });
  } catch (error: any) {
    const durationMs = Math.round(performance.now() - started);
    const diagnostics = String(error?.message || error || 'Python execution failed').slice(0, 8000);
    send(id, { type: 'result', status: 'RUNTIME_ERROR', stdout, stderr, diagnostics, durationMs, runMs: durationMs, provider: 'Pyodide CPython/WebAssembly', exitCode: 1, outputTruncated });
  } finally {
    namespace.destroy?.();
  }
}

async function runClang(language: 'c' | 'cpp', id: string, source: string, stdin: string) {
  const compiler = await loadClang(language, id);
  send(id, { type: 'status', status: 'COMPILING', message: `Compiling ${language === 'c' ? 'C11' : 'C++17'} with Clang in WebAssembly…` });
  const started = performance.now();
  const result = await compiler.run(source, stdin, { compileArgs: ['-O1'] });
  const diagnostics = Array.isArray(result.errors) ? result.errors.join('\n') : String(result.errors || '');
  const compileFailed = Boolean(diagnostics) && result.exitCode == null;
  const status = compileFailed ? 'COMPILE_ERROR' : result.exitCode === 0 ? 'COMPLETED' : 'RUNTIME_ERROR';
  const stdout = String(result.stdout || '').slice(0, OUTPUT_LIMIT);
  const stderr = String(result.stderr || '').slice(0, OUTPUT_LIMIT);
  const outputTruncated = String(result.stdout || '').length > OUTPUT_LIMIT || String(result.stderr || '').length > OUTPUT_LIMIT;
  if (stdout) send(id, { type: 'output', stream: 'stdout', text: stdout });
  if (stderr) send(id, { type: 'output', stream: 'stderr', text: stderr });
  send(id, {
    type: 'result', status, stdout, stderr, diagnostics: diagnostics.slice(0, 8000),
    durationMs: Math.round(performance.now() - started),
    compileMs: result.compileMs, runMs: result.runMs, provider: 'Clang 22 / WASI WebAssembly',
    exitCode: result.exitCode, outputTruncated
  });
}

workerScope.onmessage = async (event: MessageEvent<WorkerCommand>) => {
  const command = event.data;
  if (command.type === 'dispose') {
    try { (await cCompilerPromise)?.dispose(); } catch { /* worker is closing */ }
    try { (await cppCompilerPromise)?.dispose(); } catch { /* worker is closing */ }
    workerScope.close();
    return;
  }
  if (command.type !== 'run') return;
  try {
    if (command.language === 'python') await runPython(command.id, command.source, command.stdin);
    else await runClang(command.language, command.id, command.source, command.stdin);
  } catch (error: any) {
    const message = String(error?.message || error || 'Runtime initialization failed').slice(0, 5000);
    send(command.id, { type: 'result', status: 'UNAVAILABLE', stdout: '', stderr: '', diagnostics: message, durationMs: 0, provider: command.language === 'python' ? 'Pyodide CPython/WebAssembly' : 'Clang WebAssembly', exitCode: null, outputTruncated: false });
  }
};
