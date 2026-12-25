// Sends only bundled synthetic fixtures to the running local NEXORA server.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.argv[2] || 'http://localhost:3000';
const cases = [
  ['printed.png', 'image/png', 'Read the heading.', /mitosis|cell division/i],
  ['handwritten.jpg', 'image/jpeg', 'Read the equation.', /force|mass|acceleration|F\s*=/i],
  ['geometry.png', 'image/png', 'Explain the geometry diagram.', /triangle|angle|shape|circle/i],
  ['graph.png', 'image/png', 'Explain the graph.', /distance|time|chart|bar|axis|axes/i]
];
for (const [file, mime, question, expected] of cases) {
  const bytes = await readFile(new URL('../tests/fixtures/study-vision/' + file, import.meta.url));
  const image = `data:${mime};base64,${bytes.toString('base64')}`;
  const response = await fetch(base + '/api/or/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Request-ID': crypto.randomUUID() },
    body: JSON.stringify({ messages: [{ role: 'user', content: [
      { type: 'text', text: question }, { type: 'image_url', image_url: { url: image } }
    ] }], maxTokens: 700 }), signal: AbortSignal.timeout(150000)
  });
  assert.equal(response.status, 200, file + ' HTTP');
  assert.match(response.headers.get('content-type') || '', /text\/event-stream/);
  const body = await response.text();
  assert.match(body, /: processing image/, file + ' early stream');
  assert.ok(body.includes('data: [DONE]'), file + ' completed');
  const answer = body.split(/\r?\n/).filter(line => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map(line => JSON.parse(line.slice(6)).choices?.[0]?.delta?.content || '').join('');
  assert.match(answer, expected, file + ' grounded answer');
  console.log(file, 'PASS', 'completed and content matched');
}
