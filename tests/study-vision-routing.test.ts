import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { imageInputModels, retryAfterMilliseconds } from '../src/server/visionCapabilities';
import { streamUnifiedChatToExpress } from '../src/server/aiProviders';
import { validateStudyImage } from '../src/server/studyImages';

const png = 'data:image/png;base64,' + readFileSync('tests/fixtures/study-vision/printed.png').toString('base64');
const jpeg = 'data:image/jpeg;base64,' + readFileSync('tests/fixtures/study-vision/handwritten.jpg').toString('base64');
class Sink extends EventEmitter {
  headersSent = false; destroyed = false; writableEnded = false; code = 200; chunks = '';
  setHeader() {} flushHeaders() { this.headersSent = true; }
  write(s: string) { this.headersSent = true; this.chunks += s; }
  end() { this.writableEnded = true; }
  status(n: number) { this.code = n; return this; }
  json(body: unknown) { this.chunks = JSON.stringify(body); this.end(); }
}
const sse = (text: string) => new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
const imageMessage = (url: string) => [{ role: 'user' as const, content: [
  { type: 'text' as const, text: 'Explain this diagram.' }, { type: 'image_url' as const, image_url: { url } }
] }];

test('catalog modalities exclude text-only and automatic routes; retry headers are parsed', () => {
  assert.deepEqual(imageInputModels([
    { id: 'name-vl', architecture: { input_modalities: ['text'] } },
    { id: 'actual', architecture: { input_modalities: ['text', 'image'] } },
    { id: 'openrouter/free', architecture: { input_modalities: ['image'] } }
  ], ['name-vl', 'actual', 'openrouter/free']), ['actual']);
  assert.equal(retryAfterMilliseconds('2'), 2000);
  assert.equal(retryAfterMilliseconds('invalid'), undefined);
  assert.equal(validateStudyImage(png).error, undefined);
  assert.equal(validateStudyImage(jpeg).error, undefined);
  assert.ok(validateStudyImage('data:image/svg+xml;base64,AAAA').error);
});

test('vision failover, cancellation and stream isolation', async () => {
  const savedFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  try {
    process.env.OPENROUTER_API_KEY = 'test';
    process.env.OPENAI_API_KEY = ''; process.env.GROQ_API_KEY = 'test'; process.env.GEMINI_ENABLED = 'false';
    process.env.OPENROUTER_VISION_MODEL = 'primary';
    process.env.OPENROUTER_VISION_MODELS = 'secondary';
    for (const status of [429, 503]) {
      process.env.OPENROUTER_BASE_URL = 'https://test-' + status + '.invalid';
      process.env.OPENROUTER_VISION_MODEL = 'primary-' + status;
      const calls: string[] = [];
      globalThis.fetch = (async (url: any, init: any) => {
        if (String(url).endsWith('/models')) return Response.json({ data: [
          { id: 'primary-' + status, architecture: { input_modalities: ['text', 'image'] } },
          { id: 'secondary', architecture: { input_modalities: ['text', 'image'] } }
        ] });
        const body = JSON.parse(init.body); calls.push(body.model);
        assert.ok(body.messages[0].content[1].image_url.url.startsWith('data:image/'));
        return body.model.startsWith('primary') ? Response.json({ error: { message: 'overloaded' } }, { status }) : sse('Diagram interpreted.');
      }) as typeof fetch;
      const sink = new Sink();
      await streamUnifiedChatToExpress({ messages: imageMessage(status === 429 ? png : jpeg) }, sink as any);
      assert.match(sink.chunks, /Diagram interpreted/);
      assert.ok(calls.includes('secondary'));
      assert.equal(calls.filter(m => m.startsWith('primary')).length, status === 503 ? 2 : 1);
    }
    const aborted = new AbortController(); aborted.abort();
    let calls = 0;
    globalThis.fetch = (async () => { calls++; throw new Error('unexpected'); }) as typeof fetch;
    await streamUnifiedChatToExpress({ messages: [{ role: 'user', content: 'Hello' }], signal: aborted.signal }, new Sink() as any);
    assert.equal(calls, 0);
    globalThis.fetch = (async (url: any) => {
      if (String(url).includes('groq.com')) return sse('Text answer');
      return Response.json({ error: { message: 'unavailable' } }, { status: 503 });
    }) as typeof fetch;
    const text = new Sink();
    await streamUnifiedChatToExpress({ messages: [{ role: 'user', content: 'Hello' }], preferredProvider: 'groq' }, text as any);
    assert.match(text.chunks, /Text answer/);
    const partial = new Sink();
    let partialCalls = 0;
    globalThis.fetch = (async () => {
      partialCalls++;
      return new Response('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\ndata: {"error":{"code":503}}\n\n');
    }) as typeof fetch;
    await streamUnifiedChatToExpress({ messages: [{ role: 'user', content: 'Hello' }] }, partial as any);
    assert.equal(partialCalls, 1);
    assert.match(partial.chunks, /Partial/);
    assert.match(partial.chunks, /interrupted/);
    process.env.OPENROUTER_VISION_MODEL = 'primary-503';
    globalThis.fetch = (async (url: any) => {
      if (String(url).endsWith('/models')) return Response.json({ data: [
        { id: 'primary-503', architecture: { input_modalities: ['text', 'image'] } }
      ] });
      return new Response('data: {"choices":[{"delta":{"content":"Partial diagram"}}]}\n\ndata: {"error":{"code":503}}\n\n');
    }) as typeof fetch;
    const imagePartial = new Sink();
    await streamUnifiedChatToExpress({ messages: imageMessage(png), localFallbackText: 'Recognized text: mitosis' }, imagePartial as any);
    assert.match(imagePartial.chunks, /Partial diagram/);
    assert.match(imagePartial.chunks, /Local extraction follows/);
    assert.match(imagePartial.chunks, /mitosis/);
    assert.match(imagePartial.chunks, /\[DONE\]/);
  } finally {
    globalThis.fetch = savedFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
  }
});
