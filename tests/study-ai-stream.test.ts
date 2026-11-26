import test from 'node:test';
import assert from 'node:assert/strict';
import { apiService } from '../src/services/api';

test('OpenRouter SSE preserves repeated tokens, whitespace, and punctuation across split events', async () => {
  const originalFetch = globalThis.fetch;
  const emitted: string[] = [];
  const wire = [
    'data: {"choices":[{"delta":{"content":"the "}}]}\r\n\r\n',
    'data: {"choices":[{"delta":{"content":"the "}}]}\r\n\r\n',
    'data: {"choices":[{"delta":{"content":"  !!"}}]}\r\n\r\n',
    'data: [DONE]\r\n\r\n'
  ].join('');
  const bytes = new TextEncoder().encode(wire);
  globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 13));
      controller.enqueue(bytes.slice(13, 57));
      controller.enqueue(bytes.slice(57));
      controller.close();
    }
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

  try {
    const result = await apiService.openRouterChatStream({ messages: [], onToken: (delta) => emitted.push(delta) });
    assert.equal(result.text, 'the the   !!');
    assert.equal(emitted.join(''), result.text);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenRouter SSE reports malformed event JSON instead of silently truncating', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('data: {broken}\n\n', { status: 200 });
  try {
    await assert.rejects(() => apiService.openRouterChatStream({ messages: [] }), /invalid event data/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
