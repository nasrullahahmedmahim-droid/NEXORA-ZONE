import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchTutorChat, TutorConnectionError } from '../src/services/tutorChatTransport';

test('image chat retries a dropped connection once with the same request ID and body', async () => {
  const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
  const fetcher: typeof fetch = async (url, options) => {
    calls.push([url, options]);
    if (calls.length === 1) throw new TypeError('Failed to fetch');
    return new Response('data: [DONE]\n\n');
  };
  const response = await fetchTutorChat('{}', 'test-id', undefined, true, fetcher);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], '/api/or/chat');
  assert.deepEqual(calls[0][1], calls[1][1]);
});

test('persistent connection failures are classified without exposing payloads', async () => {
  const fetcher: typeof fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(fetchTutorChat('private body', 'test-id', undefined, true, fetcher),
    (error: unknown) => error instanceof TutorConnectionError && error.requestId === 'test-id' && !error.message.includes('private body'));
});

test('HTTP errors and cancellation are not retried', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return new Response('', { status: 503 }); };
  assert.equal((await fetchTutorChat('{}', 'test-id', undefined, true, fetcher)).status, 503);
  const controller = new AbortController();
  controller.abort();
  const aborted: typeof fetch = async () => { calls++; throw controller.signal.reason; };
  await assert.rejects(fetchTutorChat('{}', 'test-id', controller.signal, true, aborted));
  assert.equal(calls, 2);
});
