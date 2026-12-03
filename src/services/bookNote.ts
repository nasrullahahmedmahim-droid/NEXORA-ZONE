import type { DocumentItem } from '../types';

export type BookNoteColor = 'yellow' | 'blue' | 'green' | 'pink';
export interface BookNoteBookmark { id: string; pageNumber: number; citation: string; label: string; documentVersion: string; createdAt: string }
export interface BookNoteAnnotation { id: string; kind: 'highlight' | 'note'; pageNumber: number; citation: string; quote: string; note: string; color: BookNoteColor; startOffset: number; endOffset: number; documentVersion: string; createdAt: string; updatedAt: string }
export interface BookNoteConceptRecord { id: string; text: string; documentId: string; documentVersion: string; citation: string; createdAt: string }
export interface BookNoteState { documentId: string; documentVersion: string; currentPage: number; highestPage: number; boundaryEnabled: boolean; boundaryPage: number; bookmarks: BookNoteBookmark[]; annotations: BookNoteAnnotation[]; conceptRecords: BookNoteConceptRecord[]; readPages: number[]; readingSeconds: number; sourceChanged: boolean }

const KEY_PREFIX = 'nexora_booknote_v1';
const COLORS: BookNoteColor[] = ['yellow', 'blue', 'green', 'pink'];
const makeId = () => `bn_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;

export function bookNoteDocumentVersion(doc: DocumentItem): string {
  const hash = (doc.parsedStructure as any)?.contentHash;
  return typeof hash === 'string' && hash ? hash : [doc.size, doc.uploadedAt, doc.pageCount, doc.parsedStructure?.extractionVersion || 0].join(':');
}
function keyFor(ownerId: string, documentId: string) { return `${KEY_PREFIX}:${encodeURIComponent(ownerId)}:${encodeURIComponent(documentId)}`; }
function blank(doc: DocumentItem): BookNoteState {
  return { documentId: doc.id, documentVersion: bookNoteDocumentVersion(doc), currentPage: 1, highestPage: 1, boundaryEnabled: false, boundaryPage: 1, bookmarks: [], annotations: [], conceptRecords: [], readPages: [], readingSeconds: 0, sourceChanged: false };
}
export function readBookNoteState(storage: Pick<Storage, 'getItem'>, ownerId: string, doc: DocumentItem): BookNoteState {
  const fallback = blank(doc);
  try {
    const parsed = JSON.parse(storage.getItem(keyFor(ownerId, doc.id)) || 'null');
    if (!parsed || parsed.documentId !== doc.id) return fallback;
    const sameVersion = parsed.documentVersion === fallback.documentVersion;
    const maxPage = Math.max(1, doc.pageCount || doc.pages?.length || 1);
    return {
      ...fallback, currentPage: Math.max(1, Math.min(maxPage, Number(parsed.currentPage) || 1)),
      highestPage: sameVersion ? Math.max(1, Math.min(maxPage, Number(parsed.highestPage) || 1)) : 1,
      boundaryEnabled: Boolean(parsed.boundaryEnabled) && sameVersion,
      boundaryPage: sameVersion ? Math.max(1, Math.min(maxPage, Number(parsed.boundaryPage) || 1)) : Math.max(1, Math.min(maxPage, Number(parsed.highestPage) || 1)),
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks.filter((item: any) => item && typeof item.id === 'string' && Number.isInteger(item.pageNumber) && typeof item.citation === 'string' && typeof item.documentVersion === 'string').slice(-500) : [],
      annotations: Array.isArray(parsed.annotations) ? parsed.annotations.filter((item: any) => item && typeof item.id === 'string' && ['highlight', 'note'].includes(item.kind) && Number.isInteger(item.pageNumber) && typeof item.quote === 'string' && typeof item.documentVersion === 'string' && COLORS.includes(item.color)).slice(-1000) : [],
      conceptRecords: Array.isArray(parsed.conceptRecords) ? parsed.conceptRecords.filter((item: any) => item && typeof item.id === 'string' && typeof item.text === 'string' && typeof item.citation === 'string' && typeof item.documentVersion === 'string').slice(-200) : [],
      readPages: sameVersion && Array.isArray(parsed.readPages) ? parsed.readPages.filter((page: unknown) => Number.isInteger(page) && Number(page) >= 1 && Number(page) <= maxPage).slice(-maxPage) : [],
      readingSeconds: sameVersion && Number.isFinite(parsed.readingSeconds) ? Math.max(0, Math.floor(parsed.readingSeconds)) : 0,
      sourceChanged: !sameVersion
    };
  } catch { return fallback; }
}
export function writeBookNoteState(storage: Pick<Storage, 'setItem'>, ownerId: string, state: BookNoteState): void {
  const { sourceChanged: _sourceChanged, ...saved } = state;
  storage.setItem(keyFor(ownerId, state.documentId), JSON.stringify(saved));
}
export function addBookNoteBookmark(state: BookNoteState, pageNumber: number, citation: string, label = ''): BookNoteState {
  if (state.bookmarks.some((bookmark) => bookmark.pageNumber === pageNumber && bookmark.documentVersion === state.documentVersion)) return state;
  const createdAt = new Date().toISOString();
  return { ...state, bookmarks: [...state.bookmarks, { id: makeId(), pageNumber, citation, label: label.trim().slice(0, 120), documentVersion: state.documentVersion, createdAt }] };
}
export function addBookNoteAnnotation(state: BookNoteState, input: Omit<BookNoteAnnotation, 'id' | 'documentVersion' | 'createdAt' | 'updatedAt'>): BookNoteState {
  if ((!input.quote.trim() && input.kind === 'highlight') || input.quote.length > 2000 || !COLORS.includes(input.color) || input.startOffset < 0 || input.endOffset < input.startOffset) throw new Error('Select a valid passage before highlighting it.');
  const now = new Date().toISOString();
  return { ...state, annotations: [...state.annotations, { ...input, id: makeId(), documentVersion: state.documentVersion, createdAt: now, updatedAt: now }].slice(-1000) };
}
export function removeBookNoteItem(state: BookNoteState, id: string): BookNoteState {
  return { ...state, bookmarks: state.bookmarks.filter((item) => item.id !== id), annotations: state.annotations.filter((item) => item.id !== id) };
}
export function updateBookNoteAnnotation(state: BookNoteState, id: string, note: string): BookNoteState {
  return { ...state, annotations: state.annotations.map((item) => item.id === id ? { ...item, note: note.slice(0, 2000), updatedAt: new Date().toISOString() } : item) };
}
export function updateBookNoteProgress(state: BookNoteState, pageNumber: number, pageCount: number, elapsedSeconds = 0): BookNoteState {
  const page = Math.max(1, Math.min(pageCount || 1, Math.floor(pageNumber) || 1));
  return { ...state, currentPage: page, highestPage: Math.max(state.highestPage, page), readPages: [...new Set([...state.readPages, page])].sort((a, b) => a - b), readingSeconds: state.readingSeconds + Math.max(0, Math.floor(elapsedSeconds)) };
}
export function renderBookNoteHighlights(text: string, annotations: BookNoteAnnotation[], pageNumber: number, documentVersion: string): Array<{ text: string; color?: BookNoteColor; annotationId?: string }> {
  const ranges = annotations.filter((item) => item.kind === 'highlight' && item.pageNumber === pageNumber && item.documentVersion === documentVersion && item.endOffset <= text.length && text.slice(item.startOffset, item.endOffset) === item.quote)
    .sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);
  const result: Array<{ text: string; color?: BookNoteColor; annotationId?: string }> = [];
  let cursor = 0;
  for (const item of ranges) {
    if (item.startOffset < cursor) continue;
    if (item.startOffset > cursor) result.push({ text: text.slice(cursor, item.startOffset) });
    result.push({ text: item.quote, color: item.color, annotationId: item.id });
    cursor = item.endOffset;
  }
  if (cursor < text.length) result.push({ text: text.slice(cursor) });
  return result.length ? result : [{ text }];
}
