import test from 'node:test';
import assert from 'node:assert/strict';
import type { DocumentItem } from '../src/types';
import { addBookNoteAnnotation, addBookNoteBookmark, bookNoteDocumentVersion, readBookNoteState, renderBookNoteHighlights, updateBookNoteProgress, writeBookNoteState } from '../src/services/bookNote';

const doc: DocumentItem = { id: 'doc-1', name: 'chapter.pdf', size: 100, type: 'pdf', pageCount: 3, pages: [{ pageNumber: 1, text: 'alpha beta gamma' }, { pageNumber: 2, text: 'delta' }, { pageNumber: 3, text: 'omega' }], extractedText: '', uploadedAt: '2026-12-02T00:00:00Z' };
function memoryStorage(): Storage { const data = new Map<string, string>(); return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); }, removeItem: (key) => { data.delete(key); }, clear: () => data.clear(), key: (index) => [...data.keys()][index] ?? null, get length() { return data.size; } } as Storage; }

test('BookNote state is isolated by owner and document and progress respects source version', () => {
  const storage = memoryStorage();
  let state = readBookNoteState(storage, 'owner-a', doc);
  state = addBookNoteBookmark(state, 1, 'Page 1', 'Start');
  state = updateBookNoteProgress(state, 2, 3, 15);
  writeBookNoteState(storage, 'owner-a', state);
  assert.equal(readBookNoteState(storage, 'owner-b', doc).bookmarks.length, 0);
  assert.equal(readBookNoteState(storage, 'owner-a', { ...doc, id: 'doc-2' }).bookmarks.length, 0);
  const changed = readBookNoteState(storage, 'owner-a', { ...doc, size: 101 });
  assert.equal(changed.sourceChanged, true);
  assert.equal(changed.highestPage, 1);
  assert.equal(changed.readPages.length, 0);
  assert.equal(changed.bookmarks.length, 1);
});

test('BookNote highlights render only when the exact saved passage and document version still match', () => {
  const base = readBookNoteState(memoryStorage(), 'owner-a', doc);
  const marked = addBookNoteAnnotation(base, { kind: 'highlight', pageNumber: 1, citation: 'Page 1', quote: 'beta', note: '', color: 'blue', startOffset: 6, endOffset: 10 });
  const rendered = renderBookNoteHighlights('alpha beta gamma', marked.annotations, 1, bookNoteDocumentVersion(doc));
  assert.deepEqual(rendered.map((part) => part.text), ['alpha ', 'beta', ' gamma']);
  assert.equal(renderBookNoteHighlights('changed text', marked.annotations, 1, bookNoteDocumentVersion(doc))[0].text, 'changed text');
  assert.equal(renderBookNoteHighlights('alpha beta gamma', marked.annotations, 1, 'new-version')[0].text, 'alpha beta gamma');
});
