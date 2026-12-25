import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { localDocumentFallback, streamUnifiedChatToExpress } from '../src/server/aiProviders';

class Sink extends EventEmitter {
  headersSent = false; destroyed = false; writableEnded = false; chunks = ''; code = 200;
  setHeader() {} flushHeaders() { this.headersSent = true; }
  write(value: string) { this.headersSent = true; this.chunks += value; }
  end() { this.writableEnded = true; }
  status(value: number) { this.code = value; return this; }
  json(value: unknown) { this.chunks = JSON.stringify(value); this.end(); }
}

test('free router follows explicit models and document evidence survives a quota failure', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  try {
    Object.assign(process.env, {
      OPENROUTER_API_KEY: 'test', OPENROUTER_MODEL: 'test-a:free',
      OPENROUTER_FALLBACK_MODELS: 'test-b:free,test-c:free',
      OPENROUTER_FREE_ROUTER_FALLBACK: 'true', OPENAI_API_KEY: '', GROQ_API_KEY: '', GEMINI_ENABLED: 'false'
    });
    const calls: string[] = [];
    globalThis.fetch = (async (_url: unknown, init: any) => {
      const model = JSON.parse(init.body).model;
      calls.push(model);
      if (model === 'openrouter/free') return new Response('data: {"choices":[{"delta":{"content":"Answer"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      return Response.json({ error: { message: 'Provider temporarily rate-limited upstream' } }, { status: 429 });
    }) as typeof fetch;
    const sink = new Sink();
    await streamUnifiedChatToExpress({ messages: [{ role: 'user', content: 'Hello' }] }, sink as any);
    assert.deepEqual(calls, ['test-a:free', 'test-b:free', 'test-c:free', 'openrouter/free']);
    assert.match(sink.chunks, /Answer/);

    const messages = [{ role: 'user' as const, content: 'What is ATP?\n\n--- RETRIEVED UPLOADED DOCUMENT PASSAGES ---\nPage 2\nATP stores energy.\n\nAllowed source labels (cite these exact labels): Page 2' }];
    assert.match(localDocumentFallback(messages) || '', /Page 2\nATP stores energy/);
    let quotaCalls = 0;
    globalThis.fetch = (async () => {
      quotaCalls++;
      return Response.json({ error: { message: 'Rate limit exceeded: free-models-per-day' } }, { status: 429 });
    }) as typeof fetch;
    const document = new Sink();
    await streamUnifiedChatToExpress({ messages }, document as any);
    assert.match(document.chunks, /ATP stores energy/);
    assert.match(document.chunks, /temporarily unavailable/);
    assert.match(document.chunks, /\[DONE\]/);
    const afterQuota = quotaCalls;
    process.env.OPENROUTER_MODEL = 'different:free';
    await streamUnifiedChatToExpress({ messages }, new Sink() as any);
    assert.equal(quotaCalls, afterQuota, 'A shared daily cap should prevent further free-model requests');
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});
