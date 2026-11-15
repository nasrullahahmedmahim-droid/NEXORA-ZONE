import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentItem } from '../src/types';
import { buildDocumentOutline, continueDocumentWalkthrough, isCompleteDocumentRequest, readDocumentWalkthrough, WALKTHROUGH_BATCH_SIZE } from '../src/services/documentWalkthrough';

const makeStore = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, values };
};
const makeDoc = (count = 7): DocumentItem => ({ id: 'doc-1', name: 'Networks.pdf', type: 'pdf', size: 100, pageCount: count,
  uploadedAt: 'today', extractedText: '', pages: Array.from({ length: count }, (_, i) => ({ pageNumber: i + 1, citationLabel: `Page ${i + 1}`, title: `Topic ${i + 1}`, text: i === 2 ? '[No selectable text found on this page.]' : `Verified source content for page ${i + 1}.` })) });

test('complete-document requests are detected without classifying short questions', () => {
  assert.equal(isCompleteDocumentRequest('Explain every page of the PDF'), true);
  assert.equal(isCompleteDocumentRequest('Give me a complete walkthrough of the document'), true);
  assert.equal(isCompleteDocumentRequest('What is a subnet mask?'), false);
});

test('document outline preserves every source location and flags unavailable pages', () => {
  const outline = buildDocumentOutline(makeDoc(4));
  assert.deepEqual(outline.map(item => item.citationLabel), ['Page 1', 'Page 2', 'Page 3', 'Page 4']);
  assert.equal(outline[2].hasReadableText, false);
  assert.equal(outline[0].heading, 'Topic 1');
});

test('walkthrough batches five pages and resumes with a durable page coverage ledger', async () => {
  const store = makeStore(), doc = makeDoc(), calls: number[] = [];
  const run = () => continueDocumentWalkthrough({ storage: store, doc, ownerId: 'alice', depth: 'deep', explainPage: async page => {
    calls.push(page.pageNumber); return { answer: `Explanation ${page.pageNumber}`, citations: [`[Page ${page.pageNumber}]`] };
  } });
  const first = await run();
  assert.equal(WALKTHROUGH_BATCH_SIZE, 5);
  assert.equal(first.pages.filter(page => page.status === 'complete').length, 4);
  assert.equal(first.pages.filter(page => page.status === 'unavailable').length, 1);
  assert.equal(first.pages.filter(page => page.status === 'pending').length, 2);
  assert.deepEqual(calls, [1, 2, 4, 5]);
  const second = await run();
  assert.equal(second.pages.filter(page => page.status === 'complete').length, 6);
  assert.equal(second.pages.filter(page => page.status === 'pending').length, 0);
  assert.equal(readDocumentWalkthrough(store, 'bob', doc.id), undefined);
});

test('failed page generation preserves completed pages for continuation', async () => {
  const store = makeStore(), doc = makeDoc(3);
  let failed = false;
  await assert.rejects(() => continueDocumentWalkthrough({ storage: store, doc, ownerId: 'alice', depth: 'detailed', explainPage: async page => {
    if (page.pageNumber === 2 && !failed) { failed = true; throw new Error('temporary provider failure'); }
    return { answer: 'Done', citations: [`[Page ${page.pageNumber}]`] };
  } }), /temporary provider failure/);
  const saved = readDocumentWalkthrough(store, 'alice', doc.id);
  assert.equal(saved?.pages[0].status, 'complete');
  assert.equal(saved?.pages[1].status, 'pending');
  const resumed = await continueDocumentWalkthrough({ storage: store, doc, ownerId: 'alice', depth: 'detailed', explainPage: async page => ({ answer: 'Recovered', citations: [`[Page ${page.pageNumber}]`] }) });
  assert.equal(resumed.pages.every(page => page.status !== 'pending'), true);
});
