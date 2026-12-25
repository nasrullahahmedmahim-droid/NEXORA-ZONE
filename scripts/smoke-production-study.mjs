import { readFileSync } from 'node:fs';

const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const fixture = name => readFileSync(new URL('../tests/fixtures/study-vision/' + name, import.meta.url));

// A small, synthetic PDF with a real text layer and valid cross-reference table.
function samplePdf() {
  const stream = 'BT /F1 16 Tf 50 740 Td (Photosynthesis converts light energy into chemical energy.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xref = Buffer.byteLength(pdf);
  pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(pdf + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
}

async function request(path, body) {
  const start = Date.now();
  try {
    const response = await fetch(base + path, {
      ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(90000)
    });
    const text = await response.text();
    const type = response.headers.get('content-type') || '';
    let json;
    try { json = JSON.parse(text); } catch { /* SSE */ }
    const visible = type.includes('text/event-stream')
      ? text.split('\n').filter(line => line.startsWith('data: {')).map(line => {
          try { return JSON.parse(line.slice(5)).choices?.[0]?.delta?.content || ''; } catch { return ''; }
        }).join('')
      : '';
    console.log(JSON.stringify({ path, status: response.status, type, ms: Date.now() - start,
      done: text.includes('[DONE]'), sample: (visible || json?.extractedText || json?.error || '').slice(0, 200),
      ...(path === '/api/version' ? { version: json } : {}) }));
  } catch (error) { console.log(JSON.stringify({ path, error: error.name })); }
}
for (const path of ['/api/version', '/api/health']) await request(path);
for (const question of ['hi', 'hello', 'What is 3 times 7?', 'Explain Fourier Series']) {
  await request('/api/or/chat', { messages: [{ role: 'user', content: question }], maxTokens: 512 });
}
for (const [name, mime] of [['printed.png', 'image/png'], ['handwritten.jpg', 'image/jpeg'], ['handwriting-style-equation.png', 'image/png']]) {
  await request('/api/or/chat', { messages: [{ role: 'user', content: [
    { type: 'text', text: 'Read and explain this image.' },
    { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + fixture(name).toString('base64') } }
  ] }], maxTokens: 512 });
}
const pdf = { fileName: 'synthetic-photosynthesis.pdf', fileType: 'application/pdf', fileBase64: samplePdf().toString('base64') };
await request('/api/or/document', { ...pdf, action: 'extract' });
await request('/api/or/document', { ...pdf, action: 'qa', question: 'What does photosynthesis convert?' });
