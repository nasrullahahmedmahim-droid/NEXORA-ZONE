import test from 'node:test';
import assert from 'node:assert/strict';
import { splitDocumentIntoChunks, retrieveHybridPassages, isBroadDocumentQuery } from '../src/server/ragRetrieval';

test('long tables retain column headers and slide provenance in every chunk', () => {
  const rows = Array.from({ length: 130 }, (_, i) => `| Experiment ${i + 1} | ${i * 17} volts |`);
  const text = ['| Experiment | Voltage |', '| --- | --- |', ...rows].join('\n');
  const chunks = splitDocumentIntoChunks([{ pageNumber: 7, citationLabel: 'Slide 7', text }], {
    sourceType: 'pptx', maxChunkChars: 1200
  });
  assert.ok(chunks.length > 2);
  for (const chunk of chunks) {
    assert.match(chunk.content, /^\| Experiment \| Voltage \|\n\| --- \| --- \|/);
    assert.equal(chunk.metadata.slide_number, 7);
    assert.equal(chunk.metadata.citationLabel, 'Slide 7');
  }
  const candidates = chunks.map(c => ({
    docId: 'slides', docTitle: 'Lab', sourceType: 'pptx', pageNumber: c.page_number,
    chunkIndex: c.chunk_index, citationLabel: c.metadata.citationLabel, content: c.content, metadata: c.metadata
  }));
  const results = retrieveHybridPassages(candidates, 'Experiment 100 voltage', { maxPassages: 2 });
  assert.match(results[0].text, /Experiment 100/);
  assert.match(results[0].citation, /Slide 7/);
});

test('specific visual questions are ranked instead of sampled as overviews', () => {
  assert.equal(isBroadDocumentQuery('Explain this graph'), false);
  assert.equal(isBroadDocumentQuery('Explain this PDF'), true);
  assert.equal(isBroadDocumentQuery('Summarize the entire presentation including graphs'), true);
});
