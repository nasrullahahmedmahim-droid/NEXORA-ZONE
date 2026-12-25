import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { openRouterReason, providerRequestContext } from '../src/server/providerDiagnostics';
import { streamUnifiedChatToExpress } from '../src/server/aiProviders';

class Sink extends EventEmitter {
  headersSent = false; destroyed = false; writableEnded = false;
  code = 200; body: any;
  status(code: number) { this.code = code; return this; }
  json(body: unknown) { this.body = body; this.writableEnded = true; }
}

test('OpenRouter errors are reduced to fixed, safe reasons', () => {
  for (const [status, message, expected] of [
    [401, 'private detail', 'authentication'], [402, 'private detail', 'credits'],
    [403, 'private detail', 'forbidden'], [404, 'No endpoints found for model', 'model_unavailable'],
    [400, 'private detail', 'invalid_request'], [408, 'private detail', 'timeout'],
    [429, 'Rate limit exceeded: free-models-per-day', 'free_daily_limit'],
    [429, 'Rate limit exceeded: free-models-per-minute', 'free_minute_limit'],
    [429, 'model is rate-limited upstream', 'upstream_rate_limit'],
    [503, 'private detail', 'outage']
  ] as const) assert.equal(openRouterReason(status, { error: { message } }), expected);
});

test('stream failure retains a sanitized reason and request ID through cooldown', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  const originalWarn = console.warn;
  const logs: string[] = [];
  try {
    Object.assign(process.env, {
      OPENROUTER_API_KEY: 'test-key', OPENROUTER_MODEL: 'diagnostic:free',
      OPENROUTER_FALLBACK_MODELS: 'diagnostic:free', OPENROUTER_FREE_ROUTER_FALLBACK: 'false',
      OPENAI_API_KEY: '', GROQ_API_KEY: '', GEMINI_ENABLED: 'false'
    });
    console.warn = value => { logs.push(String(value)); };
    globalThis.fetch = (async () => Response.json({ error: {
      message: 'Rate limit exceeded: free-models-per-day PRIVATE_CONTENT'
    } }, { status: 429 })) as typeof fetch;
    const run = () => providerRequestContext.run({ requestId: 'test-request' }, async () => {
      const sink = new Sink();
      await streamUnifiedChatToExpress({ messages: [{ role: 'user', content: 'PRIVATE_PROMPT' }] }, sink as any);
      assert.equal(sink.code, 503);
      assert.equal(sink.body.code, 'openrouter_free_daily_limit');
      assert.equal(sink.body.requestId, 'test-request');
    });
    await run();
    await run();
    assert.ok(logs.some(line => line.includes('"cached":true')));
    assert.ok(logs.every(line => line.includes('test-request') && !/PRIVATE_|test-key/.test(line)));
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});
