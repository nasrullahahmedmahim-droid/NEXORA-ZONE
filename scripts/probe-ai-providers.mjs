// Live, independent provider checks. No user documents or credentials are printed.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
if (!process.argv.includes('--live')) {
  console.error('Pass --live to send a small test prompt to configured providers.');
  process.exit(1);
}
const vision = process.argv.includes('--vision');
const image = vision ? 'data:image/png;base64,' + (await readFile('tests/fixtures/study-vision/printed.png')).toString('base64') : null;
const prompt = vision ? 'Read the heading in this image. Reply with the heading only.' : 'Reply with exactly NEXORA_OK.';
const openrouterModels = [...new Set([
  process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
  ...(process.env.OPENROUTER_FALLBACK_MODELS || process.env.OPENROUTER_FALLBACK_MODEL || 'google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free').split(',')
].map(s => s.trim()).filter(Boolean))].slice(0, 3);
const jobs = [];
const add = (provider, key, model, url, body, headers) => {
  if (key) jobs.push({ provider, model, url, body, headers: headers(key) });
  else console.log(JSON.stringify({ provider, model, skipped: 'not configured', requestType: vision ? 'vision' : 'text' }));
};
const compatible = (model) => ({ model, max_tokens: 300, stream: false, messages: [{ role: 'user', content: image ? [
  { type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }
] : prompt }] });
const bearer = key => ({ Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' });
for (const model of openrouterModels) {
  if (vision && !['nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free', ...(process.env.OPENROUTER_VISION_MODELS || '').split(',').map(s => s.trim())].includes(model)) continue;
  add('openrouter', process.env.OPENROUTER_API_KEY, model, (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '') + '/chat/completions', compatible(model), bearer);
}
if (!vision) {
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  add('groq', process.env.GROQ_API_KEY, model, 'https://api.groq.com/openai/v1/chat/completions', compatible(model), bearer);
}
{
  const model = vision ? process.env.OPENAI_VISION_MODEL || 'gpt-4.1-mini' : process.env.OPENAI_MODEL || 'gpt-4.1-mini';
  const body = compatible(model); delete body.max_tokens; body.max_completion_tokens = 300;
  add('openai', process.env.OPENAI_API_KEY, model, 'https://api.openai.com/v1/chat/completions', body, bearer);
}
if (process.env.GEMINI_ENABLED === 'true') {
  const raw = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const allowed = ['gemini-2.5-flash','gemini-2.5-pro','gemini-2.5-flash-lite','gemini-2.0-flash','gemini-flash-latest','gemini-flash-lite-latest','gemini-pro-latest'];
  const model = allowed.includes(raw) ? raw : 'gemini-2.5-flash';
  add('gemini', process.env.GEMINI_API_KEY, model, 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
    { contents: [{ role: 'user', parts: [{ text: prompt }, ...(image ? [{ inlineData: { mimeType: 'image/png', data: image.split(',')[1] } }] : [])] }], generationConfig: { maxOutputTokens: 300 } },
    key => ({ 'x-goog-api-key': key, 'Content-Type': 'application/json' }));
} else console.log(JSON.stringify({ provider: 'gemini', skipped: 'GEMINI_ENABLED is false', requestType: vision ? 'vision' : 'text' }));
for (const job of jobs) {
  const started = Date.now();
  try {
    const res = await fetch(job.url, { method: 'POST', headers: job.headers, body: JSON.stringify(job.body), signal: AbortSignal.timeout(25000) });
    const data = await res.json().catch(() => ({}));
    const answer = data.choices?.[0]?.message?.content || data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    const category = res.ok ? (answer.trim() ? 'success' : 'empty_response') : res.status === 429 ? 'rate_limit' : [401,403].includes(res.status) ? 'authentication' : res.status >= 500 ? 'upstream_unavailable' : 'request_rejected';
    const verified = res.ok && (vision ? /mitosis|cell division/i.test(answer) : answer.includes('NEXORA_OK'));
    console.log(JSON.stringify({ provider: job.provider, model: job.model, status: res.status, category, verified, requestType: vision ? 'vision' : 'text', elapsedMs: Date.now() - started }));
    if (!verified) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ provider: job.provider, model: job.model, category: error.name === 'TimeoutError' ? 'timeout' : 'connection', requestType: vision ? 'vision' : 'text', elapsedMs: Date.now() - started }));
    process.exitCode = 1;
  }
}
