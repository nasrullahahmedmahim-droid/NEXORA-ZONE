// Sends synthetic test prompts to configured providers only with --live.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createServer as createSocket } from 'node:net';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

if (!process.argv.includes('--live')) {
  console.error('Pass --live to send synthetic prompts to configured providers.');
  process.exit(1);
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function unusedPort() {
  const socket = createSocket();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}
async function start(env = {}) {
  const port = await unusedPort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), ...env }, stdio: 'ignore'
  });
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) break;
    try { if ((await fetch(base + '/api/health')).ok) return { base, stop: () => child.kill() }; } catch {}
    await delay(250);
  }
  child.kill();
  throw new Error('Local server did not start');
}
async function post(base, route, body) {
  return fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(150000) });
}
function report(name, pass, status) {
  console.log(JSON.stringify({ test: name, pass, status }));
  if (!pass) process.exitCode = 1;
}
async function chat(base, name, messages, expected) {
  const response = await post(base, '/api/or/chat', { messages });
  const body = await response.text();
  const chunks = body.split(/\r?\n/).filter(line => line.startsWith('data: ')).map(line => line.slice(6));
  let answer = '';
  for (const chunk of chunks) {
    if (chunk === '[DONE]') continue;
    try { answer += JSON.parse(chunk).choices?.[0]?.delta?.content || ''; } catch {}
  }
  const pass = response.ok && chunks.includes('[DONE]') && expected.test(answer);
  report(name, pass, response.status);
  return answer;
}
const user = content => ({ role: 'user', content });
function syntheticPdf() {
  const stream = 'BT /F1 16 Tf 72 720 Td (The test planet has three moons.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n', offsets = [0];
  objects.forEach((obj, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += (i+1) + ' 0 obj\n' + obj + '\nendobj\n'; });
  const xref = Buffer.byteLength(pdf);
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(pdf + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
}
let local, injected, unavailable;
const failureServer = createServer((_req, res) => { res.writeHead(503, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"test upstream unavailable"}}'); });
try {
  local = await start();
  const first = await chat(local.base, 'text conversation', [user('Reply with the single word NEXORA_OK.')], /NEXORA_OK/i);
  await chat(local.base, 'follow-up', [user('Remember the code ORBIT42.'), { role: 'assistant', content: 'I will remember ORBIT42.' }, user('What was the code? Reply with the code only.')], /ORBIT42/i);
  await chat(local.base, 'new conversation', [user('What is 2 + 2? Reply with the number.')], /\b(4|four)\b/i);
  const pdf = await post(local.base, '/api/ai/parse-document', { fileName: 'test.pdf', fileType: 'application/pdf', fileBase64: syntheticPdf().toString('base64') });
  const parsed = await pdf.json();
  report('PDF extraction', pdf.ok && /three moons/i.test(parsed.document?.extractedText || ''), pdf.status);
  if (pdf.ok && parsed.document?.extractedText) {
    await chat(local.base, 'PDF question', [user('Use this document to answer how many moons the test planet has. Document: ' + parsed.document.extractedText)], /three|\b3\b/i);
  }
  const image = 'data:image/png;base64,' + (await readFile('tests/fixtures/study-vision/printed.png')).toString('base64');
  await chat(local.base, 'image understanding', [user([{ type: 'text', text: 'Read the heading in this image.' }, { type: 'image_url', image_url: { url: image } }])], /mitosis|cell division/i);
  await new Promise(resolve => failureServer.listen(0, '127.0.0.1', resolve));
  injected = await start({ OPENROUTER_API_KEY: 'local-failure-test', OPENROUTER_BASE_URL: 'http://127.0.0.1:' + failureServer.address().port + '/v1',
    OPENAI_API_KEY: '', GEMINI_ENABLED: 'false' });
  await chat(injected.base, 'primary failure with real Groq fallback', [user('Reply with exactly NEXORA_OK.')], /NEXORA_OK/i);
  const visionFailure = await post(injected.base, '/api/or/chat', { messages: [user([{ type: 'text', text: 'Read the image.' }, { type: 'image_url', image_url: { url: image } }])] });
  report('vision failure isolated', visionFailure.status === 503, visionFailure.status);
  await chat(injected.base, 'text after vision failure', [user('Reply with exactly NEXORA_OK.')], /NEXORA_OK/i);
  unavailable = await start({ OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', GROQ_API_KEY: '', GEMINI_ENABLED: 'false' });
  const noProviders = await post(unavailable.base, '/api/or/chat', { messages: [user('Hello')] });
  report('all providers unavailable', noProviders.status === 503, noProviders.status);
} finally {
  local?.stop(); injected?.stop(); unavailable?.stop(); failureServer.close();
}
