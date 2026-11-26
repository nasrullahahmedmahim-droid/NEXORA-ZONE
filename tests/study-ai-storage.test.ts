import test from 'node:test';
import assert from 'node:assert/strict';
import { splitChunks, studyAiSchemaSetupMessage } from '../src/server/studyAiRoutes';
import { retrieveHybridPassages, splitDocumentIntoChunks, type RetrievalCandidate } from '../src/server/ragRetrieval';
import { buildReaderPageRagRequest } from '../src/services/documentRag';

test('server document chunks preserve page citations and source content', () => {
  const chunks = splitChunks([
    { pageNumber: 4, citationLabel: 'Page 4', title: 'Dynamic programming', text: 'Bellman recurrence preserves optimal substructure.' },
    { pageNumber: 5, citationLabel: 'Slide 5', title: 'Worked example', text: 'A second source passage.' }
  ]);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].page_number, 4);
  assert.equal(chunks[0].section_title, 'Dynamic programming');
  assert.equal(chunks[0].metadata.citationLabel, 'Page 4');
  assert.match(chunks[0].content, /Bellman recurrence/);
  assert.equal(chunks[1].page_number, 5);
});

test('failed extraction pages cannot enter grounded retrieval chunks', () => {
  const chunks = splitDocumentIntoChunks([
    { pageNumber: 1, text: 'watermark footer only', extractionStatus: 'failed' },
    { pageNumber: 2, text: 'A readable page with the graph definition and proof.', extractionStatus: 'complete' }
  ]);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].page_number, 2);
});

test('hybrid retrieval honors explicit page and numbered-question references', () => {
  const candidates: RetrievalCandidate[] = [
    { docId: 'exam', docTitle: 'Exam.pdf', sourceType: 'pdf', pageNumber: 1, chunkIndex: 0, citationLabel: 'Page 1', content: '1. Prove that every tree with n vertices has n minus 1 edges.' },
    { docId: 'exam', docTitle: 'Exam.pdf', sourceType: 'pdf', pageNumber: 2, chunkIndex: 1, citationLabel: 'Page 2', content: '2. Draw the graph and determine its adjacency matrix.' }
  ];
  const page = retrieveHybridPassages(candidates, 'Explain page 2');
  assert.ok(page.some((item) => item.pageNumber === 2 && item.citation.includes('Page 2')));
  const question = retrieveHybridPassages(candidates, 'Solve question 1');
  assert.equal(question.length, 1);
  assert.equal(question[0].pageNumber, 1);
  assert.match(question[0].text, /tree with n vertices/);
});

test('server document chunking bounds long paragraphs without losing text', () => {
  const text = 'x'.repeat(7001);
  const chunks = splitChunks([{ pageNumber: 1, text }]);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((chunk) => chunk.content.length <= 3000));
  assert.equal(chunks.map((chunk) => chunk.content).join('').replace(/\s/g, ''), text);
});

test('missing Study AI relations report a migration setup issue, not an ownership mismatch', () => {
  assert.match(studyAiSchemaSetupMessage({ code: 'PGRST205' }) || '', /20261125220000_study_ai_documents\.sql/);
  assert.match(studyAiSchemaSetupMessage({ code: '42P01' }) || '', /database schema is not installed/i);
  assert.equal(studyAiSchemaSetupMessage({ code: '42501' }), null);
  assert.equal(studyAiSchemaSetupMessage(null), null);
});

test('PDF reader RAG request carries only the selected page content and citation', () => {
  const request = buildReaderPageRagRequest({
    id: 'doc-1', name: 'Discrete Mathematics.pdf', type: 'pdf', size: 200,
    pageCount: 2, uploadedAt: 'now', extractedText: 'all pages',
    pages: [
      { pageNumber: 1, citationLabel: 'Page 1', text: 'first page' },
      { pageNumber: 2, citationLabel: 'Page 2 — Graphs', text: 'vertices A and B connect by edge e.' }
    ]
  }, 2, 'Explain the graph');
  assert.equal(request.docId, 'doc-1');
  assert.equal(request.targetPage, 2);
  assert.equal(request.selectedPageContent, 'vertices A and B connect by edge e.');
  assert.deepEqual(request.pages, [{ pageNumber: 2, citationLabel: 'Page 2 — Graphs', title: undefined, text: 'vertices A and B connect by edge e.' }]);
});

test('PDF reader does not relabel whole-document text as a missing page', () => {
  const request = buildReaderPageRagRequest({
    id: 'doc-1', name: 'Scanned.pdf', type: 'pdf', size: 200,
    pageCount: 2, uploadedAt: 'now', extractedText: 'all-page transcript', pages: []
  }, 2, 'Explain');
  assert.equal(request.selectedPageContent, '');
  assert.deepEqual(request.pages, []);
});
