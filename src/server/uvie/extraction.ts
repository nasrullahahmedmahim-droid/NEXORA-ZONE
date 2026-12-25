import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { isVisualEvidence, type VisualEvidence, type VisualTask } from './schema';
import type { UnifiedChatMessage } from '../aiProviders';

export const visualRequestContext = new AsyncLocalStorage<{ requestId: string }>();
export function visualStage(stage: string, details: { count?: number; status?: number; errorType?: string; message?: string } = {}) {
  const requestId = visualRequestContext.getStore()?.requestId;
  if (requestId && (process.env.UVIE_TRACE === '1' || process.env.NVIE_TRACE === '1'))
    console.info(JSON.stringify({ event: 'nvie_stage', requestId, stage, ...details }));
}
/** Opt-in diagnostics contain counts and states only. */
export function visualTrace(event: string, details: Record<string, string | number | boolean>) {
  if (process.env.UVIE_TRACE === '1' || process.env.NVIE_TRACE === '1') console.info(JSON.stringify({ event: 'nvie_' + event, requestId: visualRequestContext.getStore()?.requestId, ...details }));
}
const workerFile = fileURLToPath(new URL('../../../scripts/uvie_worker.py', import.meta.url));
let worker: ChildProcessWithoutNullStreams | undefined;
let busy = false;
let idle: ReturnType<typeof setTimeout> | undefined;
export function shutdownVisualWorker() {
  if (idle) clearTimeout(idle);
  if (worker && !busy) { worker.kill(); worker = undefined; }
}
function pythonPath() {
  const local = fileURLToPath(new URL('../../../.venv-nvie/', import.meta.url));
  const interpreter = resolve(local, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const bundled = fileURLToPath(new URL('../../../.uvie-python/.ready', import.meta.url));
  if (process.env.NVIE_PYTHON) return process.env.NVIE_PYTHON;
  if (existsSync(interpreter)) return interpreter;
  if (existsSync(bundled)) {
    try {
      const command = JSON.parse(readFileSync(bundled, 'utf8')).python;
      if (typeof command === 'string' && ['/usr/bin/python3', 'python3.11', 'python3.12', 'python3'].includes(command)) return command;
    } catch { /* Older build markers used python3. */ }
    return 'python3';
  }
  return '';
}

/** Configuration presence only. A successful extraction is the runtime check. */
export function visualRuntimeStatus() {
  return { localOcrConfigured: Boolean(pythonPath()) };
}
function getWorker(python: string) {
  if (worker && !worker.killed) return worker;
  const bundled = fileURLToPath(new URL('../../../.uvie-python/', import.meta.url));
  const child = spawn(python, ['-u', workerFile], {
    stdio: 'pipe', windowsHide: true,
    env: existsSync(resolve(bundled, '.ready'))
      ? { ...process.env, PYTHONPATH: [bundled, process.env.PYTHONPATH].filter(Boolean).join(process.platform === 'win32' ? ';' : ':') }
      : process.env
  });
  // Never forward worker stderr, which can contain OCR library diagnostics.
  child.stderr.resume();
  child.on('error', () => { if (worker === child) worker = undefined; });
  child.on('exit', () => { if (worker === child) worker = undefined; });
  worker = child;
  return child;
}

export function inferVisualTask(question: string): VisualTask {
  if (/\b(graph|chart|plot|histogram|bar chart|pie chart)\b/i.test(question)) return 'chart';
  if (/\b(flowchart|flow chart|process diagram|workflow)\b/i.test(question)) return 'flowchart';
  if (/\b(geometry|triangle|angle|circle|geometric)\b/i.test(question)) return 'geometry';
  if (/\b(photo|photograph|object|picture of)\b/i.test(question)) return 'photo';
  if (/\b(text|read|notes|transcribe|equation|table)\b/i.test(question)) return 'notes';
  return 'auto';
}

export async function extractVisualEvidence(url: string, task: VisualTask, signal?: AbortSignal): Promise<VisualEvidence | null> {
  const python = pythonPath();
  // Share the persistent worker without dropping concurrent student requests.
  const deadline = Date.now() + 15000;
  while (busy && !signal?.aborted && Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 100));
  if (!python || busy || signal?.aborted) {
    visualTrace('worker_skipped', { configured: Boolean(python), busy, aborted: Boolean(signal?.aborted) });
    return null;
  }
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!match || match[1].length > 14_000_000) return null;
  visualTrace('worker_request', { task, bytesEncoded: match[1].length });
  busy = true;
  if (idle) clearTimeout(idle);
  const child = getWorker(python);
  return new Promise(resolveResult => {
    const lines = createInterface({ input: child.stdout });
    let settled = false;
    const finish = (result: VisualEvidence | null, kill = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      child.off('exit', died); child.off('error', died);
      child.stdin.off('error', died);
      lines.close();
      if (kill) { child.kill(); if (worker === child) worker = undefined; }
      busy = false;
      if (!kill) {
        idle = setTimeout(() => { if (!busy && worker === child) { child.kill(); worker = undefined; } }, 60_000);
        idle.unref();
      }
      resolveResult(result);
    };
    const abort = () => { visualTrace('worker_stopped', { reason: 'timeout_or_cancel' }); finish(null, true); };
    const died = () => { visualTrace('worker_stopped', { reason: 'process_or_pipe_error' }); finish(null, true); };
    const timer = setTimeout(abort, 60_000);
    child.once('exit', died); child.once('error', died);
    child.stdin.once('error', died);
    signal?.addEventListener('abort', abort, { once: true });
    lines.once('line', line => {
      try {
        const response = JSON.parse(line);
        const result = response.ok && isVisualEvidence(response.result) ? response.result : null;
        visualTrace('worker_result', result ? {
          valid: true, category: result.category, ocrLines: result.text.length,
          shapes: result.shapes.length, lines: result.lines.length, nodes: result.nodes.length,
          connections: result.connections.length, chart: Boolean(result.chart),
          modules: result.transforms.join(',')
        } : { valid: false });
        finish(result);
      } catch { finish(null, true); }
    });
    child.stdin.write(JSON.stringify({ data: match[1], task }) + '\n');
  });
}

export function formatVisualEvidence(evidence: VisualEvidence): string | null {
  if (!evidence.text.length && !evidence.shapes.length && !evidence.nodes.length && !evidence.chart && !evidence.objects.length) {
    return 'The image was decoded locally, but no reliable text, shapes or object labels were extracted. Advanced visual interpretation is currently unavailable. Try a clearer image or configure a local vision model.';
  }
  const parts = ['Local image extraction', 'Advanced visual interpretation is currently unavailable. The following is extracted evidence.'];
  if (evidence.text.length) parts.push('**Recognized text**\n' + evidence.text.slice(0, 30)
    .map(t => `- ${t.text.replace(/[\r\n]/g, ' ')} (OCR confidence ${Math.round(t.confidence * 100)}%)`).join('\n'));
  if (evidence.shapes.length) {
    const counts = new Map<string, number>();
    for (const s of evidence.shapes) counts.set(s.kind, (counts.get(s.kind) || 0) + 1);
    parts.push('**Shape candidates**\n' + [...counts].map(([kind, count]) => `- ${kind} ${count}`).join('\n'));
  }
  if (evidence.measurements.length) parts.push('**Estimated pixel-based angles**\n' + evidence.measurements.slice(0, 8)
    .map(m => `- Shape ${m.shapeIndex + 1} ${m.angles.join('°, ')}°`).join('\n'));
  if (evidence.nodes.length) parts.push('**Possible diagram nodes**\n' + evidence.nodes.slice(0, 20).map(n => `- ${n.label}`).join('\n'));
  if (evidence.connections.length) parts.push('Connector candidates were detected. Their direction and meaning are unverified.');
  if (evidence.objects.length) parts.push('**Object candidates**\n' + evidence.objects.map(o => `- ${o.label} (${Math.round(o.confidence * 100)}% confidence)`).join('\n'));
  if (evidence.chart) {
    parts.push(`Possible ${evidence.chart.kind} chart detected. Chart classification is estimated.`);
    if (evidence.chart.values.length) parts.push('Estimated bar values from OCR tick calibration: ' + evidence.chart.values.join(', ') + '.');
    else parts.push('Numeric values could not be reliably calibrated.');
  }
  parts.push('Coordinates and shapes are estimates. Check them against the original image.');
  return parts.join('\n\n').slice(0, 12000);
}

/** Student-facing last resort when no semantic model can answer. */
export function formatStudentVisualFallback(evidence: VisualEvidence[]): string {
  const sections = evidence.map((item, index) => {
    const parts: string[] = [];
    const lines = item.text.filter(line => line.confidence >= 0.55 && line.text.trim())
      .slice(0, 20).map(line => line.text.trim());
    if (lines.length) parts.push('I can make out the following text, which may contain recognition errors.\n\n' + lines.map(line => '> ' + line.replace(/[\r\n]+/g, ' ')).join('\n'));
    const shapes = [...new Set(item.shapes.map(shape => shape.kind))];
    if (shapes.length) parts.push('The image may contain ' + shapes.join(' and ') + ' shapes. Their labels and relationships could not be verified.');
    if (item.chart?.values.length) parts.push('The chart appears to contain values near ' + item.chart.values.join(', ') + '. These estimates need checking against the image.');
    return parts.length ? (evidence.length > 1 ? 'Image ' + (index + 1) + '\n\n' : '') + parts.join('\n\n') : '';
  }).filter(Boolean);
  return sections.length
    ? sections.join('\n\n') + '\n\nI could not verify the full visual interpretation. A clearer crop or the missing labels would help me explain or solve it accurately.'
    : 'I could not reliably read the image this time. Please try a clearer crop or type the relevant question and labels so I can help.';
}

/** Optional explicitly configured loopback Ollama inference. Never pulls a model. */
export async function localVision(urls: string[], question: string, signal?: AbortSignal, evidence: VisualEvidence[] = []): Promise<string | null> {
  const model = process.env.NVIE_OLLAMA_MODEL;
  if (!model) { visualTrace('ollama_skipped', { configured: false }); return null; }
  let endpoint: URL;
  try { endpoint = new URL(process.env.NVIE_OLLAMA_URL || 'http://127.0.0.1:11434'); } catch { return null; }
  if (endpoint.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname) ||
      endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search) return null;
  try {
    const timeout = AbortSignal.timeout(60_000);
    const response = await fetch(new URL('/api/generate', endpoint), { method: 'POST', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      body: JSON.stringify({ model, prompt: question + (evidence.length ? '\nLocal extraction candidates, with uncertain pixel coordinates:\n' + JSON.stringify(evidence).slice(0, 16000) : ''), images: urls.map(u => u.split(',')[1]), stream: false }) });
    if (!response.ok) { visualTrace('ollama_failed', { status: response.status }); return null; }
    const result = await response.json() as { response?: unknown; done?: boolean };
    return result.done && typeof result.response === 'string' && result.response.trim() ? result.response.trim().slice(0, 30000) : null;
  } catch { visualTrace('ollama_failed', { unavailable: true }); return null; }
}

