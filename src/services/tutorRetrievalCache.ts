type Passage = { docId: string; docTitle: string; pageNumber: number; citation: string; title?: string; text: string; score: number };
type DocumentVersion = { id: string; parsedStructure?: { extractionVersion?: number }; uploadedAt?: string };
const entries = new Map<string, { expires: number; passages: Passage[] }>();
const TTL = 30_000;

export function tutorRetrievalKey(owner: string, conversation: string, docs: DocumentVersion[], query: string,
  boundary?: { documentId: string; pageNumber: number }): string {
  return JSON.stringify([owner, conversation, docs.map(d => [d.id, d.parsedStructure?.extractionVersion ?? null, d.uploadedAt ?? null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))), query.normalize('NFKC').trim().replace(/\s+/g, ' '), boundary || null]);
}
export function readTutorRetrieval(key: string, now = Date.now()): Passage[] | null {
  const entry = entries.get(key);
  if (!entry || entry.expires <= now) { entries.delete(key); return null; }
  return entry.passages.map(p => ({ ...p }));
}
export function writeTutorRetrieval(key: string, passages: Passage[], now = Date.now()) {
  if (!passages.length) return;
  if (entries.size >= 24) entries.delete(entries.keys().next().value!);
  entries.set(key, { expires: now + TTL, passages: passages.map(p => ({ ...p })) });
}
export function clearTutorRetrieval() { entries.clear(); }
