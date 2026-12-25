// Local HTTP validation only. Provider keys are disabled for this test.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  env: { ...process.env, NODE_ENV: 'test', PORT: String(port), OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', GEMINI_ENABLED: 'false', GROQ_API_KEY: '' },
  stdio: 'ignore'
});
function paddedPng(png) {
  const type = Buffer.from('npAD');
  const chunk = Buffer.alloc(Math.floor(9.8 * 1024 * 1024) - png.length);
  chunk.writeUInt32BE(chunk.length - 12); type.copy(chunk, 4);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, -4)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4);
  return Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
}
try {
  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + '/api/health')).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error('Local server did not start.');
  const names = ['printed.png', 'handwritten.jpg', 'geometry.png', 'circuit.png', 'graph.png', 'biology.png', 'flowchart.png', 'mixed.png', 'large.png', 'corrupted.png'];
  for (const name of names) {
    let bytes = await readFile('tests/fixtures/study-vision/' + (name === 'large.png' || name === 'corrupted.png' ? 'printed.png' : name));
    if (name === 'large.png') bytes = paddedPng(bytes);
    if (name === 'corrupted.png') bytes = bytes.subarray(0, 30);
    const image = 'data:image/' + (name.endsWith('.jpg') ? 'jpeg' : 'png') + ';base64,' + bytes.toString('base64');
    const response = await fetch(base + '/api/or/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text: 'Explain this image.' }, { type: 'image_url', image_url: { url: image } }] }] }) });
    const body = await response.json();
    const pass = name === 'corrupted.png' ? response.status === 415 : response.status === 503 && /image-capable provider/i.test(body.error);
    console.log(name, pass ? 'PASS' : 'FAIL', response.status);
    if (!pass) process.exitCode = 1;
  }
} finally { server.kill(); }
