// Run with node --import tsx scripts/trace-study-image.mjs --live.
// Only bundled synthetic images are sent. No image, prompt or credential is printed.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { messagesContainImages, streamUnifiedChatToExpress } from '../src/server/aiProviders.ts';
import { validateChatImages, validateStudyImage } from '../src/server/studyImages.ts';
import { classifyProviderFailure } from '../src/server/providerDiagnostics.ts';

if (!process.argv.includes('--live')) {
  console.error('Pass --live to send bundled synthetic images to configured providers.');
  process.exit(1);
}
const cases = [
  ['printed.png', 'Read the heading.', /mitosis|cell division/i],
  ['handwritten.jpg', 'Read the equation.', /force|mass|acceleration/i],
  ['geometry.png', 'Explain the mathematical diagram.', /triangle|90|right angle/i],
  ['graph.png', 'Interpret the graph and its axes.', /distance|time/i]
];
const originalFetch = globalThis.fetch;
let expectedUrl = '';
globalThis.fetch = async (url, init) => {
  const response = await originalFetch(url, init);
  if (String(url).endsWith('/chat/completions')) {
    const body = JSON.parse(init.body);
    const parts = body.messages.flatMap(m => Array.isArray(m.content) ? m.content : []);
    const part = parts.find(p => p.type === 'image_url');
    const imageUrl = part?.image_url?.url;
    const validation = validateStudyImage(imageUrl);
    const error = response.ok ? null : (await response.clone().json().catch(() => ({}))).error;
    const failure = error ? classifyProviderFailure((error.message || '') + ' ' + (typeof error.metadata?.raw === 'string' ? error.metadata.raw : ''), response.status) : null;
    const knownMessages = ['Provider returned error', 'No endpoints found', 'Unauthorized', 'Too Many Requests'];
    const message = knownMessages.includes(error?.message) ? error.message : failure ? 'Upstream request failed: ' + failure.category : null;
    const upstream = error?.metadata?.provider_name;
    console.log(JSON.stringify({ stage: 'upstream', model: body.model, stream: body.stream,
      imagePart: Boolean(part), unchanged: imageUrl === expectedUrl, bytes: validation.bytes,
      mime: typeof imageUrl === 'string' ? /^data:(image\/(?:png|jpeg|webp));base64,/.exec(imageUrl)?.[1] : null,
      status: response.status, category: failure?.category || null,
      code: Number.isInteger(error?.code) && error.code >= 100 && error.code <= 599 ? error.code : null, message,
      upstream: typeof upstream === 'string' && /^[a-zA-Z0-9 ._-]{1,60}$/.test(upstream) ? upstream : null }));
  }
  return response;
};
class Sink extends EventEmitter {
  headersSent = false; destroyed = false; writableEnded = false; statusCode = 200; output = '';
  setHeader() {} flushHeaders() { this.headersSent = true; }
  write(s) { this.headersSent = true; this.output += s; }
  end() { this.writableEnded = true; }
  status(s) { this.statusCode = s; return this; }
  json() { this.end(); }
}
try {
  for (const [file, question, expected] of cases) {
    const bytes = await readFile('tests/fixtures/study-vision/' + file);
    const mime = file.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
    expectedUrl = 'data:' + mime + ';base64,' + bytes.toString('base64');
    const messages = [{ role: 'user', content: [
      { type: 'text', text: question }, { type: 'image_url', image_url: { url: expectedUrl } }
    ] }];
    const serialized = JSON.stringify({ messages });
    const decoded = JSON.parse(serialized);
    const imageError = validateChatImages(decoded.messages);
    const local = await originalFetch('http://localhost:3000/api/or/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: serialized,
      signal: AbortSignal.timeout(150000)
    });
    const localBody = await local.text();
    let answer = '';
    for (const line of localBody.split(/\r?\n/)) {
      if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
      try { answer += JSON.parse(line.slice(6)).choices?.[0]?.delta?.content || ''; } catch {}
    }
    console.log(JSON.stringify({ stage: 'localhost', file, mime, bytes: bytes.length,
      valid: !imageError, detected: messagesContainImages(decoded.messages), status: local.status,
      completed: localBody.includes('[DONE]'), understood: expected.test(answer) }));
    // Trace one real upstream invocation using the same parsed payload and streaming router.
    if (file === 'printed.png' || file === 'handwritten.jpg') {
      const sink = new Sink();
      await streamUnifiedChatToExpress({ messages: decoded.messages, visionRequired: messagesContainImages(decoded.messages) }, sink);
      console.log(JSON.stringify({ stage: 'router', file, visionRequired: true, status: sink.statusCode,
        completed: sink.output.includes('[DONE]') }));
    }
  }
} finally { globalThis.fetch = originalFetch; }
