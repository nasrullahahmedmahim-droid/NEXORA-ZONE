import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStudyImage, validateChatImages, MAX_STUDY_IMAGE_BYTES } from '../src/server/studyImages';
import { messagesContainImages, getAiProviderHealth, geminiPartsFromContent, openRouterBody } from '../src/server/aiProviders';
import { readFileSync } from 'node:fs';

const png = 'data:image/png;base64,' + readFileSync(new URL('./fixtures/study-vision/printed.png', import.meta.url)).toString('base64');
const imageMessage = (url: string) => ({ role: 'user' as const, content: [{ type: 'image_url' as const, image_url: { url } }] });

test('accepts inline PNG and preserves image detection', () => {
  assert.equal(validateStudyImage(png).error, undefined);
  assert.equal(validateChatImages([imageMessage(png)]), null);
  assert.equal(messagesContainImages([imageMessage(png)]), true);
});
test('rejects remote URLs, SVG, mismatched MIME, corrupted encoding and truncated files', () => {
  for (const url of ['https://example.org/image.png', 'data:image/svg+xml;base64,PHN2Zz4=', png.replace('image/png', 'image/jpeg'), png.slice(0, -12), png.replace('base64,', 'base64,%%%')]) {
    assert.ok(validateStudyImage(url).error, url.slice(0, 40));
  }
});
test('limits image count and size and rejects malformed messages', () => {
  assert.ok(validateChatImages(Array.from({ length: 6 }, () => imageMessage(png))));
  assert.ok(validateStudyImage('data:image/png;base64,' + 'A'.repeat(Math.ceil(MAX_STUDY_IMAGE_BYTES / 3) * 4 + 4)).error);
  assert.ok(validateChatImages([null as any]));
  assert.equal(validateChatImages([{ role: 'user', content: 'hello' }]), null);
});
test('provider health exposes model capabilities without keys', () => {
  const health = getAiProviderHealth();
  assert.ok(health.visionModels);
  assert.ok(!JSON.stringify(health.visionModels).includes('sk-'));
});
test('accepts generated educational PNG and JPEG fixtures and detects damaged PNG data', () => {
  for (const name of ['printed.png', 'handwritten.jpg', 'geometry.png', 'circuit.png', 'graph.png', 'biology.png', 'flowchart.png', 'mixed.png']) {
    const bytes = readFileSync(new URL(`./fixtures/study-vision/${name}`, import.meta.url));
    const mime = name.endsWith('.jpg') ? 'jpeg' : 'png';
    assert.equal(validateStudyImage(`data:image/${mime};base64,${bytes.toString('base64')}`).error, undefined, name);
  }
  const damaged = Buffer.from(png.split(',')[1], 'base64');
  damaged[45] ^= 1;
  assert.ok(validateStudyImage('data:image/png;base64,' + damaged.toString('base64')).error);
});
test('provider payloads contain the actual image bytes in each supported format', () => {
  const content = [{ type: 'text' as const, text: 'Explain the diagram' }, ...imageMessage(png).content];
  const body = openRouterBody({ messages: [{ role: 'user', content }], visionRequired: true }, ['google/gemma-4-31b-it:free'], true) as any;
  assert.equal(body.model, 'google/gemma-4-31b-it:free');
  assert.equal(body.messages[0].content[1].image_url.url, png);
  assert.deepEqual(geminiPartsFromContent(content), [
    { text: 'Explain the diagram' },
    { inlineData: { mimeType: 'image/png', data: png.split(',')[1] } }
  ]);
});
test('vision candidates exclude automatic routing and are checked against the catalog before use', () => {
  const previous = { primary: process.env.OPENROUTER_MODEL, fallback: process.env.OPENROUTER_FALLBACK_MODELS, declared: process.env.OPENROUTER_VISION_MODELS, key: process.env.OPENROUTER_API_KEY };
  try {
    process.env.OPENROUTER_API_KEY = 'test-only';
    process.env.OPENROUTER_MODEL = 'example/text-only';
    process.env.OPENROUTER_FALLBACK_MODELS = 'openrouter/free,google/gemma-4-31b-it:free';
    process.env.OPENROUTER_VISION_MODELS = '';
    assert.deepEqual(getAiProviderHealth().visionModels.openrouter, ['example/text-only', 'google/gemma-4-31b-it:free']);
  } finally {
    for (const [key, value] of Object.entries({ OPENROUTER_MODEL: previous.primary, OPENROUTER_FALLBACK_MODELS: previous.fallback, OPENROUTER_VISION_MODELS: previous.declared, OPENROUTER_API_KEY: previous.key })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
