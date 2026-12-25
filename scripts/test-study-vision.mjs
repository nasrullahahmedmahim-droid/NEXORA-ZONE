// Live integration test. Sends generated educational images to configured AI providers.
// Usage on Windows: node scripts/test-study-vision.mjs <fixture-directory> --live
// Add --url https://your-render-service to test an existing deployment.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const directory = args[0];
if (!directory || !args.includes('--live')) {
  console.error('Provide a fixture directory and --live to authorize provider requests.');
  process.exit(1);
}
const urlIndex = args.indexOf('--url');
const base = urlIndex >= 0 ? args[urlIndex + 1]?.replace(/\/$/, '') : 'http://127.0.0.1:3198';
if (!base) throw new Error('A URL is required after --url.');
const server = urlIndex < 0 ? spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  env: { ...process.env, NODE_ENV: 'test', PORT: '3198' }, stdio: 'ignore'
}) : null;
const cases = [
  ['printed.png', ['mitosis', 'cell division', 'daughter']],
  ['handwritten.jpg', ['force', 'mass', 'acceleration']],
  ['geometry.png', ['triangle', 'right', '90']],
  ['circuit.png', ['resistor', '10', '9']],
  ['graph.png', ['time', 'distance', 'increas']],
  ['biology.png', ['nucleus', 'membrane', 'cell']],
  ['flowchart.png', ['start', 'process', 'arrow']],
  ['mixed.png', ['ohm', 'resistor', 'voltage']]
];
function pngCrc(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function largePng(png) {
  const type = Buffer.from('npAD');
  const data = Buffer.alloc(Math.floor(9.8 * 1024 * 1024) - png.length - 12);
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0); type.copy(chunk, 4); data.copy(chunk, 8);
  chunk.writeUInt32BE(pngCrc(chunk.subarray(4, -4)), chunk.length - 4);
  return Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
}
async function chat(image, prompt) {
  const response = await fetch(base + '/api/or/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: [
      { type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }
    ] }], maxTokens: 700 }), signal: AbortSignal.timeout(90000)
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${body.slice(0, 250)}`);
  let answer = '', model = '';
  for (const line of body.split('\n')) {
    if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
    const event = JSON.parse(line.slice(6));
    model = event.model || model;
    answer += event.choices?.[0]?.delta?.content || '';
  }
  if (!answer.trim()) throw new Error('No visible streamed answer.');
  return { answer, model };
}
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + '/api/health', { signal: AbortSignal.timeout(1000) }); if (r.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error('Local or deployment health endpoint unavailable.');
  const invalid = await fetch(base + '/api/or/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.org/image.png' } }] }] }) });
  console.log('Remote image rejection:', invalid.status === 415 ? 'PASS' : `FAIL ${invalid.status}`);
  const png = await readFile(path.join(directory, 'printed.png'));
  for (const [file, terms] of [...cases, ['large.png', ['mitosis', 'cell division', 'daughter']]]) {
    const bytes = file === 'large.png' ? largePng(png) : await readFile(path.join(directory, file));
    const image = `data:image/${file.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${bytes.toString('base64')}`;
    try {
      const result = await chat(image, 'Read the visible text and explain the image. Identify labels and relationships.');
      const hits = terms.filter(term => result.answer.toLowerCase().includes(term));
      console.log(JSON.stringify({ file, model: result.model, matched: hits, expected: terms, answer: result.answer.slice(0, 600) }));
      const follow = await chat(image, 'For this same image, explain one relationship between the visible elements.');
      console.log(JSON.stringify({ file, followUpModel: follow.model, answer: follow.answer.slice(0, 400) }));
    } catch (error) {
      console.error(JSON.stringify({ file, error: error.message }));
      process.exitCode = 1;
      break;
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { server?.kill(); }
