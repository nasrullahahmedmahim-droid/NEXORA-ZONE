// Explicit live diagnostic for configured OpenRouter image models.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
if (!process.argv.includes('--live') || !process.argv[2]) {
  console.error('Usage: node scripts/probe-study-vision.mjs <png-file> --live');
  process.exit(1);
}
const key = process.env.OPENROUTER_API_KEY;
if (!key) { console.error('OpenRouter key is not configured.'); process.exit(1); }
const image = 'data:image/png;base64,' + (await readFile(process.argv[2])).toString('base64');
const models = [...new Set([
  process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
  ...(process.env.OPENROUTER_FALLBACK_MODELS || process.env.OPENROUTER_FALLBACK_MODEL || 'google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free').split(',')
].map(m => m.trim()).filter(m => m && m !== 'openrouter/free'))].slice(0, 3);
for (const model of models) {
  try {
    const response = await fetch((process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 500, messages: [{ role: 'user', content: [
        { type: 'text', text: 'Transcribe the visible text and explain it.' }, { type: 'image_url', image_url: { url: image } }
      ] }] }), signal: AbortSignal.timeout(60000)
    });
    const body = await response.json();
    const detail = response.ok ? body.choices?.[0]?.message?.content?.slice(0, 400) : String(body.error?.message || 'Provider returned an error').replaceAll(key, '[redacted]').slice(0, 250);
    console.log(JSON.stringify({ model, status: response.status, result: detail }));
    if (response.ok && detail) process.exitCode = 0;
  } catch (error) { console.log(JSON.stringify({ model, error: error.message })); }
}
