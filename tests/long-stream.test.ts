import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

test('long streamed explanation survives the first-token deadline', async () => {
  process.env.AI_PROVIDER_ATTEMPT_TIMEOUT_MS = '1000';
  process.env.GROQ_API_KEY = 'test';
  process.env.OPENROUTER_API_KEY = '';
  process.env.OPENAI_API_KEY = '';
  process.env.GEMINI_ENABLED = 'false';
  const { streamUnifiedChatToExpress } = await import('../src/server/aiProviders');
  const original = globalThis.fetch;
  class Sink extends EventEmitter {
    headersSent = false; destroyed = false; writableEnded = false; chunks = '';
    setHeader() {} flushHeaders() { this.headersSent = true; }
    write(s: string) { this.headersSent = true; this.chunks += s; }
    end() { this.writableEnded = true; this.emit('finish'); }
    status() { return this; } json() { this.end(); }
  }
  const sink = new Sink();
  globalThis.fetch = (async (_url: any, init: any) => {
    const signal = init.signal as AbortSignal;
    return new Response(new ReadableStream({
      start(controller) {
        const emit = (text: string, finish_reason: string | null) => controller.enqueue(new TextEncoder().encode(
          'data: ' + JSON.stringify({ choices: [{ delta: { content: text }, finish_reason }] }) + '\n\n'));
        emit('Cauchy-Euler: set x = e^z. ', null);
        setTimeout(() => {
          if (signal.aborted) { controller.error(signal.reason); return; }
          emit('Laplace transforms follow. Fourier analysis follows.', 'stop');
          controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
          controller.close();
        }, 1300);
      }
    }));
  }) as typeof fetch;
  try {
    await streamUnifiedChatToExpress({ messages: [{ role: 'user', content: 'Explain the formula sheet' }], timeoutMs: 10000 }, sink as any);
    assert.match(sink.chunks, /Cauchy-Euler/);
    assert.match(sink.chunks, /Fourier/);
    assert.match(sink.chunks, /\[DONE\]/);
  } finally { globalThis.fetch = original; }
});
