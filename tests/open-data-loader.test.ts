import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOpenDataLoaderJson } from '../src/server/openDataLoader';

test('OpenDataLoader JSON becomes page-cited spatial text, headings, and Markdown tables', () => {
  const pages = normalizeOpenDataLoaderJson(JSON.stringify({
    'number of pages': 2,
    title: 'Practice set',
    kids: [
      { type: 'heading', id: 1, 'page number': 1, 'heading level': 1, 'bounding box': [12, 20, 500, 60], content: 'Matrices' },
      { type: 'paragraph', id: 2, 'page number': 1, 'bounding box': [12, 70, 500, 120], content: 'Compute the product.' },
      { type: 'table', id: 3, 'page number': 1, 'bounding box': [10, 125, 510, 240], rows: [
        { type: 'table row', cells: [{ kids: [{ type: 'paragraph', content: 'A' }] }, { kids: [{ type: 'paragraph', content: 'B' }] }] },
        { type: 'table row', cells: [{ kids: [{ type: 'paragraph', content: '2' }] }, { kids: [{ type: 'paragraph', content: '3' }] }] }
      ] },
      { type: 'image', id: 4, 'page number': 2, 'bounding box': [20, 20, 480, 400] }
    ]
  }));
  assert.equal(pages.length, 2);
  assert.equal(pages[0].citationLabel, 'Page 1');
  assert.match(pages[0].text, /# Matrices/);
  assert.match(pages[0].tables?.[0] || '', /\| A \| B \|/);
  assert.deepEqual(pages[0].spatialElements?.[0].boundingBox, [12, 20, 500, 60]);
  assert.equal(pages[1].hasImages, true);
  assert.equal(pages[1].extractionStatus, 'partial');
});

test('OpenDataLoader page selection and invalid JSON are handled without fabricated pages', () => {
  const pages = normalizeOpenDataLoaderJson(JSON.stringify({ 'number of pages': 3, kids: [
    { type: 'paragraph', 'page number': 1, content: 'first page' },
    { type: 'paragraph', 'page number': 3, content: 'third page' }
  ] }), [3]);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].pageNumber, 3);
  assert.match(pages[0].text, /third page/);
  assert.throws(() => normalizeOpenDataLoaderJson('not json'), /invalid JSON/);
});
