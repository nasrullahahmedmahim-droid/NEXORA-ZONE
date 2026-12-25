// Explicit opt-in sends synthetic prompts to the configured AI provider.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';

if (!process.argv.includes('--live')) {
  console.error('Pass --live to send synthetic requests to configured providers.');
  process.exit(1);
}
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const app = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(port), NODE_ENV: 'test' }, stdio: 'ignore'
});
const base = 'http://127.0.0.1:' + port;
const results = [];
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (app.exitCode !== null) break;
    try { if ((await fetch(base + '/api/health')).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error('Benchmark server did not start.');
  const prompts = process.argv.includes('--greetings-only') ? ['Hi', 'Hello', 'How are you?'] : ['Hi', 'Hello', 'How are you?', 'What is gravity?'];
  const cases = process.argv.includes('--image-only') ? [] : prompts.map(text => ({ text }));
  if (process.argv.includes('--image') || process.argv.includes('--image-only')) {
    const bytes = await readFile('tests/fixtures/study-vision/printed.png');
    cases.push({ text: 'Read the heading in this image.', image: 'data:image/png;base64,' + bytes.toString('base64') });
  }
  for (const item of cases) {
    const start = performance.now();
    let firstTokenMs, visible = 0, complete = false, answer = '';
    const content = item.image ? [{ type: 'text', text: item.text }, { type: 'image_url', image_url: { url: item.image } }] : item.text;
    const response = await fetch(base + '/api/or/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content }], maxTokens: item.image || item.text === 'What is gravity?' ? 8192 : 256 }),
      signal: AbortSignal.timeout(150000)
    });
    if (response.body && response.ok) {
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/); buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') { complete = true; continue; }
          try {
            const delta = JSON.parse(data).choices?.[0]?.delta?.content || '';
            if (delta && firstTokenMs === undefined) firstTokenMs = Math.round(performance.now() - start);
            visible += delta.length;
            if (item.image) answer += delta;
          } catch {}
        }
      }
    }
    const result = { kind: item.image ? 'image' : item.text === 'What is gravity?' ? 'text' : 'greeting',
      status: response.status, firstTokenMs, totalMs: Math.round(performance.now() - start), complete, visibleCharacters: visible,
      ...(item.image ? { expectedImageContent: /mitosis|cell division/i.test(answer) } : {}) };
    results.push(result);
    console.log(JSON.stringify(result));
  }
  const times = results.filter(r => r.kind === 'greeting' && r.complete && r.firstTokenMs !== undefined).map(r => r.firstTokenMs).sort((a, b) => a - b);
  if (times.length) console.log(JSON.stringify({ kind: 'greeting-first-token', samples: times.length,
    p50Ms: times[Math.ceil(times.length * .5) - 1], p95Ms: times[Math.ceil(times.length * .95) - 1] }));
  if (results.some(r => !r.complete || !r.visibleCharacters)) process.exitCode = 1;
} finally { app.kill(); }
