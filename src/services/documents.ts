import { DocumentItem } from '../types';
import { storageService } from './storage';
import { apiService } from './api';
import { retrieveDocumentPassages, RetrievedDocumentPassage } from './documentContext';

/**
 * Central document intelligence service for NEXORA.
 * One upload pipeline (validate → hash/dedupe → extract → persist) shared
 * by every study module. Extraction runs server-side through the OpenRouter
 * document engine (PDF/DOCX/PPTX) with the legacy parser as fallback.
 */

export const SUPPORTED_DOC_TYPES = [
  'pdf', 'docx', 'pptx', 'txt', 'md', 'markdown',
  'png', 'jpg', 'jpeg', 'webp'
] as const;

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface UploadResult {
  document?: DocumentItem;
  error?: string;
  duplicate?: boolean;
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'does', 'did', 'are', 'was', 'were', 'have', 'has', 'had', 'can', 'could', 'would', 'should', 'about', 'into', 'than', 'then', 'them', 'they', 'their', 'there', 'your', 'you', 'our', 'please', 'explain', 'describe', 'tell', 'give', 'show']);

function words(text: string): string[] {
  return text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{3,}/gu)
    ?.map((word) => word.endsWith('ies') && word.length > 5 ? `${word.slice(0, -3)}y`
      : word.endsWith('ing') && word.length > 6 ? word.slice(0, -3)
        : word.endsWith('ed') && word.length > 5 ? word.slice(0, -2)
          : word.endsWith('es') && word.length > 5 ? word.slice(0, -2)
            : word.endsWith('s') && word.length > 4 ? word.slice(0, -1) : word)
    .filter((word) => !STOP_WORDS.has(word)) || [];
}

function pageLabel(doc: DocumentItem, page: DocumentItem['pages'][number]): string {
  if (page.citationLabel) return page.citationLabel;
  const extension = (doc.type || doc.name.split('.').pop() || '').toLowerCase();
  const kind = extension === 'ppt' || extension === 'pptx' ? 'Slide'
    : ['doc', 'docx', 'txt', 'md', 'markdown'].includes(extension) ? 'Section'
      : ['png', 'jpg', 'jpeg', 'webp'].includes(extension) ? 'Image' : 'Page';
  const title = page.title && !new RegExp(`^${kind}\\s+${page.pageNumber}$`, 'i').test(page.title) ? ` · ${page.title}` : '';
  return `${kind} ${page.pageNumber}${title}`;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  try {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `n-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/** Encode large uploads in bounded chunks to avoid quadratic string growth. */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    let binary = '';
    for (let index = offset; index < end; index += 1) binary += String.fromCharCode(bytes[index]);
    chunks.push(binary);
  }
  return btoa(chunks.join(''));
}

function validateFile(file: File): string | null {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!SUPPORTED_DOC_TYPES.includes(ext as any)) {
    return `Unsupported file type ".${ext}". Supported: ${SUPPORTED_DOC_TYPES.join(', ')}`;
  }
  if (file.size === 0) return 'File is empty';
  if (file.size > MAX_FILE_BYTES) return 'File exceeds 25 MB limit';
  return null;
}

export const documentService = {
  list(userId?: string): DocumentItem[] {
    const docs = storageService.getDocuments();
    return userId ? docs.filter((doc) => !doc.studentId || doc.studentId === userId) : docs;
  },

  remove(docId: string): void {
    storageService.saveDocuments(storageService.getDocuments().filter((d) => d.id !== docId));
  },

  /** Validate + extract + persist one file. Returns the stored DocumentItem. */
  async upload(file: File, studentId?: string, onProgress?: (stage: string) => void): Promise<UploadResult> {
    const invalid = validateFile(file);
    if (invalid) return { error: invalid };

    onProgress?.('reading');
    const buf = await file.arrayBuffer();
    const hash = await sha256Hex(buf);
    const base64 = arrayBufferToBase64(buf);

    // Duplicate detection by content hash (stored in parsedStructure.headings marker)
    const existing = this.list(studentId);
    const dup = existing.find((d) => (d.parsedStructure as any)?.contentHash === hash);
    if (dup) {
      // A local library item may predate Study AI cloud indexing. Reconcile it
      // with the authenticated document store when the original file is
      // selected again, instead of returning an ID that the server cannot own.
      const persisted = await apiService.persistStudyDocument(dup, base64, file.type || 'application/octet-stream');
      if (!persisted) return { document: dup, duplicate: true };
      const synced: DocumentItem = { ...dup, id: persisted.documentId, studentId: studentId || dup.studentId, parsedStructure: { ...(dup.parsedStructure || { headings: [] }), extractionStatus: persisted.status as any, cloudIndexed: true } };
      storageService.saveDocuments([synced, ...storageService.getDocuments().filter((doc) => doc.id !== dup.id && doc.id !== synced.id)]);
      return { document: synced, duplicate: true };
    }

    const scaffold: DocumentItem = {
      id: crypto.randomUUID(), studentId, name: file.name, size: file.size, type: file.name.split('.').pop() || '',
      mimeType: file.type || 'application/octet-stream', pageCount: 0, pages: [], extractedText: '', uploadedAt: new Date().toISOString(),
      parsedStructure: { headings: [] }
    };
    // Authenticated users let the owner-scoped server check the content hash
    // before extraction. It returns cached pages or performs extraction once.
    onProgress?.('checking existing document');
    const persisted = await apiService.persistStudyDocument(scaffold, base64, file.type || 'application/octet-stream');
    let doc: DocumentItem;
    if (persisted) {
      const pages = Array.isArray(persisted.pages) ? persisted.pages : [];
      doc = {
        ...scaffold, id: persisted.documentId, pageCount: persisted.pageCount || pages.length || 1, pages,
        extractedText: pages.map((page) => page.text).filter(Boolean).join('\n\n'),
        parsedStructure: { ...(persisted.parsedStructure || { headings: [] }), extractionStatus: persisted.status as any, cloudIndexed: true }
      };
    } else {
      onProgress?.('extracting');
      doc = await apiService.parseDocument({ fileName: file.name, fileType: scaffold.type, fileBase64: base64, studentId });
      doc.studentId = studentId || doc.studentId;
    }
    // Tag with hash + owner for local duplicate detection and account isolation.
    doc.parsedStructure = { ...(doc.parsedStructure || { headings: [] }), contentHash: hash } as any;

    // Persist (update if same id)
    const docs = storageService.getDocuments().filter((d) => d.id !== doc.id);
    docs.unshift(doc);
    storageService.saveDocuments(docs);
    onProgress?.('done');
    return { document: doc };
  },

  /** Combined text of selected documents, truncated for prompt context. */
  contextFor(docIds: string[], maxChars = 24000): string {
    const docs = storageService.getDocuments().filter((d) => docIds.includes(d.id));
    let out = '';
    for (const d of docs) {
      const pageText = d.pages?.length
        ? d.pages.map((page) => `[Source: ${d.name} | ${pageLabel(d, page)}]\n${page.text}`).join('\n\n')
        : `[Source: ${d.name} | Extracted text section]\n${d.extractedText || ''}`;
      out += `\n===== DOCUMENT: ${d.name} =====\n${pageText.slice(0, maxChars / Math.max(1, docs.length))}\n`;
      if (out.length > maxChars) break;
    }
    return out.slice(0, maxChars);
  },

  citationContextFor(docId: string, maxChars = 60000): string {
    const doc = storageService.getDocuments().find((item) => item.id === docId);
    if (!doc) return '';
    const text = doc.pages?.length
      ? doc.pages.map((page) => `[Source: ${doc.name} | ${pageLabel(doc, page)}]\n${page.text}`).join('\n\n')
      : `[Source: ${doc.name} | Extracted text section]\n${doc.extractedText || ''}`;
    return text.slice(0, maxChars);
  },

  retrieveForDocuments(docIds: string[], query: string, topK = 8, readingBoundary?: { documentId: string; pageNumber: number }): RetrievedDocumentPassage[] {
    const docs = storageService.getDocuments().filter((doc) => docIds.includes(doc.id)).map((doc) => {
      if (!readingBoundary || doc.id !== readingBoundary.documentId) return doc;
      const pages = (doc.pages || []).filter((page) => page.pageNumber <= readingBoundary.pageNumber);
      return { ...doc, pages, extractedText: pages.map((page) => page.text).join('\n\n') };
    });
    return retrieveDocumentPassages(docs, query, topK);
  },

  /** Keyword retrieval over a document's pages — lightweight local RAG. */
  retrieve(docId: string, query: string, topK = 3): Array<{ pageNumber: number; title?: string; text: string }> {
    const doc = storageService.getDocuments().find((d) => d.id === docId);
    if (!doc) return [];
    const terms = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    return doc.pages
      .map((p) => {
        const hay = `${p.title || ''} ${p.text}`.toLowerCase();
        const score = terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0);
        return { page: p, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map((x) => ({ pageNumber: x.page.pageNumber, title: x.page.title, text: x.page.text.slice(0, 2000) }));
  }
};
