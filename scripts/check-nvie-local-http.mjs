import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  env: { ...process.env, NODE_ENV: 'test', PORT: String(port), NVIE_TRACE: '1',
    OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '', GOOGLE_API_KEY: '',
    GEMINI_ENABLED: 'false', GROQ_API_KEY: '', NVIE_OLLAMA_MODEL: 'unavailable-test',
    NVIE_OLLAMA_URL: 'http://127.0.0.1:1' }, stdio: ['ignore', 'pipe', 'pipe']
});
server.stdout.on('data', chunk => {
  for (const line of String(chunk).split('\n')) if (line.includes('"event":"nvie_')) console.log(line.trim());
});
server.stderr.resume();
const base = 'http://127.0.0.1:' + port;
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/api/health')).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(ready, 'server startup');
  const cases = [
    ['printed PNG', 'tests/fixtures/study-vision/printed.png', 'png', 'Read the notes', /mitosis|cell/i],
    ['printed JPEG', 'tests/fixtures/study-vision/handwritten.jpg', 'jpeg', 'Read the notes', /Recognized text/i],
    ['equation', 'tests/fixtures/nvie/equation.png', 'png', 'Read the equation', /2x|11|solve/i],
    ['geometry', 'tests/fixtures/study-vision/geometry.png', 'png', 'Explain the geometry', /Shape candidates|angle/i],
    ['graph', 'tests/fixtures/study-vision/graph.png', 'png', 'Explain the graph', /chart|Recognized text|Estimated bar/i],
    ['flowchart', 'tests/fixtures/study-vision/flowchart.png', 'png', 'Explain the flowchart', /diagram nodes|Recognized text/i]
  ];
  for (const [name, file, mime, question, expected] of cases) {
    const image = 'data:image/' + mime + ';base64,' + (await readFile(file)).toString('base64');
    const res = await fetch(base + '/api/or/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: [
        { type: 'text', text: question }, { type: 'image_url', image_url: { url: image } }
      ] }] }), signal: AbortSignal.timeout(90000) });
    const body = await res.text();
    const events = body.split('\n').filter(l => l.startsWith('data: ') && !l.includes('[DONE]'))
      .map(l => JSON.parse(l.slice(6)));
    const answer = events.map(e => e.choices?.[0]?.delta?.content || '').join('');
    assert.ok(res.headers.get('x-request-id'), name + ' request ID');
    assert.equal(res.status, 200, name + ' HTTP');
    assert.match(answer, expected, name + ' extraction');
    assert.ok(body.includes('[DONE]'), name + ' stream complete');
    console.log(name + ' PASS');
  }
  const text = await fetch(base + '/api/or/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }) });
  console.log('Text with all providers disabled:', text.status, '(expected unavailable)');
} finally { server.kill(); }
