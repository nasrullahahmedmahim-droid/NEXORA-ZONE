import test from 'node:test';
import assert from 'node:assert/strict';
import { routeTutorRequest } from '../src/services/tutorRequestRouting';
import { formatStudentVisualFallback } from '../src/server/uvie/extraction';
import type { VisualEvidence } from '../src/server/uvie/schema';
import { openRouterBody } from '../src/server/aiProviders';
import { clearTutorRetrieval, readTutorRetrieval, tutorRetrievalKey, writeTutorRetrieval } from '../src/services/tutorRetrievalCache';

test('greetings skip historical documents, images and learning snapshots', () => {
  for (const text of ['Hi', 'Hello!', 'How are you?', 'Thanks', 'Good morning', 'Okay', 'Bye']) {
    const route = routeTutorRequest({ text, hasPreviousImage: true, hasPreviousDocument: true });
    assert.equal(route.intent, 'greeting');
    assert.equal(route.usePreviousImage, false);
    assert.equal(route.usePreviousDocument, false);
    assert.equal(route.useLearningSnapshot, false);
  }
  assert.equal(routeTutorRequest({ text: 'Hello, explain the derivative' }).intent, 'math');
});

test('attachments and explicit follow-ups select only relevant context', () => {
  assert.equal(routeTutorRequest({ text: 'Hi', hasImage: true }).intent, 'image');
  assert.equal(routeTutorRequest({ text: 'Compare', hasImage: true, hasDocument: true }).intent, 'multimodal');
  const slide = routeTutorRequest({ text: 'Explain slide 4', hasPreviousDocument: true, hasPreviousImage: true });
  assert.equal(slide.intent, 'document');
  assert.equal(slide.usePreviousImage, false);
  assert.equal(routeTutorRequest({ text: 'Explain this diagram', hasPreviousImage: true }).usePreviousImage, true);
  assert.equal(routeTutorRequest({ text: 'What is a differential equation?', hasPreviousImage: true }).usePreviousImage, false);
  assert.equal(routeTutorRequest({ text: 'What should I study next?' }).useLearningSnapshot, true);
  assert.equal(routeTutorRequest({ text: 'What is gravity?' }).useLearningSnapshot, false);
});

test('retrieval cache varies by conversation, owner, version and query and expires', () => {
  clearTutorRetrieval();
  const docs = [{ id: 'doc', parsedStructure: { extractionVersion: 1 } }];
  const key = tutorRetrievalKey('a', 'chat', docs, 'Explain slide 2');
  const passages = [{ docId: 'doc', docTitle: 'Slides', pageNumber: 2, citation: 'Slide 2', text: 'Example', score: 1 }];
  writeTutorRetrieval(key, passages, 100);
  assert.deepEqual(readTutorRetrieval(key, 101), passages);
  assert.equal(readTutorRetrieval(tutorRetrievalKey('b', 'chat', docs, 'Explain slide 2'), 101), null);
  assert.notEqual(key, tutorRetrievalKey('a', 'other', docs, 'Explain slide 2'));
  assert.notEqual(key, tutorRetrievalKey('a', 'chat', [{ id: 'doc', parsedStructure: { extractionVersion: 2 } }], 'Explain slide 2'));
  assert.equal(readTutorRetrieval(key, 30100), null);
  clearTutorRetrieval();
});

test('visual fallback presents readable evidence without diagnostic reports', () => {
  const evidence = {
    text: [{ text: 'Cell division', confidence: .9 }, { text: 'unclear', confidence: .1 }],
    shapes: [{ kind: 'triangle' }], chart: null
  } as unknown as VisualEvidence;
  const result = formatStudentVisualFallback([evidence]);
  assert.match(result, /Cell division/);
  assert.match(result, /may contain triangle/);
  assert.doesNotMatch(result, /confidence|OCR|unclear/);
  assert.match(formatStudentVisualFallback([]), /could not reliably read/);
});

test('short text requests respect token budgets while images retain capacity', () => {
  const messages = [{ role: 'user' as const, content: 'Hello' }];
  assert.equal(openRouterBody({ messages, maxTokens: 256 }, ['chat-model'], true).max_tokens, 256);
  assert.equal(openRouterBody({ messages, maxTokens: 256 }, ['nvidia/nemotron-3'], true).max_tokens, 1024);
  assert.equal(openRouterBody({ messages, maxTokens: 256, visionRequired: true }, ['nvidia/nemotron-3'], true).max_tokens, 8192);
});
