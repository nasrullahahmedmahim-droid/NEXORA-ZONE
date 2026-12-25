import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseAcademicDocument } from './documentIntelligence';
import { storeVerifiedFile, storageFailure, fileDigest } from './fileStorage';
import {
  CURRENT_EXTRACTION_VERSION,
  retrieveHybridPassages,
  splitDocumentIntoChunks,
  type RetrievalCandidate
} from './ragRetrieval';
import { clampLockerActiveSeconds, isLockerTransitionAllowed, lockerPauseDuration } from './studyLockerPolicy';
import { canonicalKnowledgeKey, KNOWLEDGE_NODE_TYPES, KNOWLEDGE_RELATIONS, normalizeKnowledgeLabel, shouldUseKnowledgeGraph, type KnowledgeNodeType, type KnowledgeRelation } from '../services/knowledgeGraphModel';

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const router = express.Router();
const bucket = 'study-ai-private';
const schemaMigration = 'supabase/migrations/20261125220000_study_ai_documents.sql';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type UserRequest = Request & { studyUserId?: string; studyDb?: SupabaseClient };

export function studyAiSchemaSetupMessage(error: { code?: string } | null | undefined) {
  return error?.code === 'PGRST205' || error?.code === '42P01'
    ? `Study AI database schema is not installed. Apply ${schemaMigration} to the configured Supabase project.`
    : null;
}

function isMissingV2RelationOrColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  return (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    /study_ai_conversation_documents|extraction_report|pages_data/i.test(msg)
  );
}

export function splitChunks(pages: any[]) {
  return splitDocumentIntoChunks(pages);
}

function dbStatusForExtraction(status: unknown): 'ready' | 'partial' | 'failed' {
  if (status === 'failed') return 'failed';
  if (status === 'partial') return 'partial';
  return 'ready';
}

function uiStatusForDb(status: unknown): 'complete' | 'partial' | 'failed' {
  if (status === 'failed') return 'failed';
  if (status === 'partial') return 'partial';
  return 'complete';
}

function mimeFromExtension(ext: string): string {
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain',
    md: 'text/markdown',
    markdown: 'text/markdown',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp'
  };
  return map[ext] || 'application/octet-stream';
}

function validateFileBuffer(fileName: string, mime: string, binary: Buffer): string | null {
  if (!binary.length || binary.length > 25 * 1024 * 1024) {
    return 'File is invalid or exceeds the 25 MB limit.';
  }
  const extension = String(fileName).split('.').pop()?.toLowerCase() || '';
  const expectedMime: Record<string, string[]> = {
    pdf: ['application/pdf', 'application/octet-stream'],
    pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/octet-stream'],
    docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream'],
    txt: ['text/plain', 'application/octet-stream'],
    md: ['text/markdown', 'text/plain', 'application/octet-stream'],
    markdown: ['text/markdown', 'text/plain', 'application/octet-stream'],
    png: ['image/png'],
    jpg: ['image/jpeg'],
    jpeg: ['image/jpeg'],
    webp: ['image/webp']
  };
  if (!expectedMime[extension]?.includes(mime)) {
    return 'The file extension and detected MIME type do not match a supported Study AI format.';
  }
  const signatureOk =
    extension === 'pdf'
      ? binary.subarray(0, 5).toString() === '%PDF-'
      : extension === 'png'
        ? binary.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : ['jpg', 'jpeg'].includes(extension)
          ? binary[0] === 0xff && binary[1] === 0xd8
          : extension === 'webp'
            ? binary.subarray(0, 4).toString() === 'RIFF' && binary.subarray(8, 12).toString() === 'WEBP'
            : ['docx', 'pptx'].includes(extension)
              ? binary.subarray(0, 2).toString() === 'PK'
              : !binary.includes(0);
  if (!signatureOk) {
    return 'The uploaded file signature is invalid for its declared format.';
  }
  return null;
}

async function ensureConversationOwnership(
  db: SupabaseClient,
  userId: string,
  conversationId: string,
  title?: string
): Promise<{ ok: true; existingTitle?: string } | { ok: false; status: number; error: string }> {
  if (!UUID_REGEX.test(conversationId)) {
    return { ok: false, status: 400, error: 'Invalid conversation ID format.' };
  }
  const { data: existing, error: lookupError } = await db
    .from('study_ai_conversations')
    .select('id,user_id,title')
    .eq('id', conversationId)
    .maybeSingle();

  if (lookupError) {
    const setupMessage = studyAiSchemaSetupMessage(lookupError);
    return { ok: false, status: 503, error: setupMessage || 'Conversation ownership could not be verified.' };
  }
  if (existing && existing.user_id !== userId) {
    return { ok: false, status: 403, error: 'This conversation belongs to another account.' };
  }
  if (!existing) {
    const { error: insertError } = await db.from('study_ai_conversations').insert({
      id: conversationId,
      user_id: userId,
      title: String(title || 'New conversation').slice(0, 100),
      updated_at: new Date().toISOString()
    });
    if (insertError) {
      // A simultaneous first write for the same conversation can win the
      // insert between our lookup and create. Re-check ownership before
      // treating that unique-key race as an authorization failure.
      if (insertError.code === '23505') {
        const { data: raced, error: rereadError } = await db
          .from('study_ai_conversations')
          .select('id,user_id,title')
          .eq('id', conversationId)
          .maybeSingle();
        if (rereadError) {
          return { ok: false, status: 503, error: 'Conversation ownership could not be verified after a concurrent create.' };
        }
        if (raced?.user_id === userId) return { ok: true, existingTitle: raced.title || title || 'New conversation' };
        if (raced) return { ok: false, status: 403, error: 'This conversation belongs to another account.' };
      }
      return { ok: false, status: 503, error: 'Conversation could not be created for this account.' };
    }
    return { ok: true, existingTitle: title || 'New conversation' };
  }
  return { ok: true, existingTitle: existing.title };
}

async function attachDocumentsToConversationRecord(
  db: SupabaseClient,
  userId: string,
  conversationId: string,
  documentIds: string[]
): Promise<{ ok: true; persistedV2: boolean } | { ok: false; status: number; error: string }> {
  const uniqueIds = [...new Set(documentIds.filter((id) => typeof id === 'string' && UUID_REGEX.test(id)))];
  if (!uniqueIds.length) return { ok: true, persistedV2: true };

  const { data: ownedDocs, error: docsError } = await db
    .from('study_ai_documents')
    .select('id')
    .eq('user_id', userId)
    .in('id', uniqueIds);
  if (docsError) {
    return { ok: false, status: 503, error: studyAiSchemaSetupMessage(docsError) || 'Document ownership could not be verified.' };
  }
  if ((ownedDocs || []).length !== uniqueIds.length) {
    return { ok: false, status: 403, error: 'One or more attachments are unavailable to this account.' };
  }

  const rows = uniqueIds.map((documentId) => ({
    user_id: userId,
    conversation_id: conversationId,
    document_id: documentId
  }));
  const { error: upsertError } = await db
    .from('study_ai_conversation_documents')
    .upsert(rows, { onConflict: 'conversation_id,document_id' });

  if (upsertError) {
    if (isMissingV2RelationOrColumn(upsertError)) {
      return { ok: true, persistedV2: false };
    }
    return { ok: false, status: 503, error: `Conversation attachment could not be saved (${upsertError.code || 'database error'}).` };
  }
  return { ok: true, persistedV2: true };
}

async function replaceDocumentChunks(
  db: SupabaseClient,
  userId: string,
  documentId: string,
  pages: any[],
  sourceType: string
) {
  const chunks = splitDocumentIntoChunks(pages, {
    documentId,
    studentId: userId,
    sourceType,
    extractionVersion: CURRENT_EXTRACTION_VERSION
  });
  await db.from('study_ai_document_chunks').delete().eq('user_id', userId).eq('document_id', documentId);
  for (let offset = 0; offset < chunks.length; offset += 100) {
    const batch = chunks.slice(offset, offset + 100).map((chunk) => ({
      ...chunk,
      document_id: documentId,
      user_id: userId
    }));
    const { error } = await db.from('study_ai_document_chunks').insert(batch);
    if (error) throw new Error(`Document indexing failed: ${error.message}`);
  }
  return chunks;
}

function serializeDocumentForClient(row: any, userId: string, chunks: any[] = []) {
  const ext = String(row.original_filename || '').split('.').pop()?.toLowerCase() || 'pdf';
  let pages: any[] = Array.isArray(row.pages_data) && row.pages_data.length ? row.pages_data : [];
  if (!pages.length && chunks.length) {
    const byPage = new Map<number, { pageNumber: number; title?: string; citationLabel?: string; parts: string[]; status?: string }>();
    for (const chunk of chunks) {
      const pageNum = Math.max(1, Number(chunk.page_number) || 1);
      const existing = byPage.get(pageNum) || {
        pageNumber: pageNum,
        title: chunk.section_title || undefined,
        citationLabel: chunk.metadata?.citationLabel || `${ext === 'pptx' ? 'Slide' : 'Page'} ${pageNum}`,
        parts: [] as string[],
        status: chunk.metadata?.extractionStatus
      };
      existing.parts.push(String(chunk.content || ''));
      byPage.set(pageNum, existing);
    }
    pages = Array.from(byPage.values())
      .sort((a, b) => a.pageNumber - b.pageNumber)
      .map((p) => ({
        pageNumber: p.pageNumber,
        citationLabel: p.citationLabel,
        title: p.title,
        text: p.parts.join('\n\n'),
        extractionStatus: p.status === 'failed' ? 'failed' : p.status === 'partial' ? 'partial' : 'complete'
      }));
  }
  const report = row.extraction_report && typeof row.extraction_report === 'object' ? row.extraction_report : undefined;
  const extractedText = pages.map((p) => `[${p.citationLabel || `Page ${p.pageNumber}`}]\n${p.text}`).join('\n\n');
  return {
    id: row.id,
    studentId: userId,
    name: row.original_filename,
    type: ext,
    mimeType: row.mime_type,
    size: Number(row.file_size) || 0,
    pageCount: Number(row.page_count) || pages.length || 1,
    pages,
    extractedText,
    uploadedAt: row.created_at || new Date().toISOString(),
    parsedStructure: {
      headings: pages.map((p) => p.title || p.citationLabel || `Page ${p.pageNumber}`),
      extractionStatus: uiStatusForDb(row.extraction_status),
      extractionNote:
        report?.warnings?.length
          ? report.warnings.join(' ')
          : row.extraction_status === 'failed'
            ? 'Extraction failed; click Reprocess to retry.'
            : `${row.page_count || pages.length || 1} pages indexed.`,
      extractionVersion: Number(row.extraction_version) || 1,
      report,
      cloudIndexed: true
    }
  };
}

async function auth(req: UserRequest, res: Response, next: (error?: unknown) => void) {
  if (!url || !anon) {
    return res.status(503).json({ error: 'Study AI authentication is not configured. Set the server Supabase URL and anon key.' });
  }
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Sign in to store Study AI attachments.' });
  try {
    const verifier = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await verifier.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: 'Your sign-in has expired. Sign in again.' });
    req.studyUserId = data.user.id;
    req.studyDb = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    next();
  } catch (error) {
    next(error);
  }
}

router.use(auth);

router.get('/documents', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  let rows: any[] | null = null;

  const v2Res = await db
    .from('study_ai_documents')
    .select('id,original_filename,mime_type,file_size,extraction_status,extraction_version,page_count,extraction_report,pages_data,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (v2Res.error && isMissingV2RelationOrColumn(v2Res.error)) {
    const v1Res = await db
      .from('study_ai_documents')
      .select('id,original_filename,mime_type,file_size,extraction_status,extraction_version,page_count,created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (v1Res.error) {
      return res.status(503).json({ error: studyAiSchemaSetupMessage(v1Res.error) || 'Could not load Study AI documents.' });
    }
    rows = v1Res.data;
  } else if (v2Res.error) {
    return res.status(503).json({ error: studyAiSchemaSetupMessage(v2Res.error) || 'Could not load Study AI documents.' });
  } else {
    rows = v2Res.data;
  }

  const docs = rows || [];
  // `pages_data` is the canonical normalized document cache for current
  // extractions. Fetch chunks only for legacy rows that need reconstruction;
  // loading thousands of duplicate chunk bodies on every library open is
  // unnecessary for documents that already have their page payload.
  const docIds = docs
    .filter((doc) => !Array.isArray(doc.pages_data) || doc.pages_data.length === 0)
    .map((doc) => doc.id);
  const chunksByDoc = new Map<string, any[]>();
  if (docIds.length) {
    const { data: chunks } = await db
      .from('study_ai_document_chunks')
      .select('document_id,chunk_index,page_number,section_title,content,metadata')
      .eq('user_id', userId)
      .in('document_id', docIds)
      .order('page_number')
      .order('chunk_index')
      .limit(4000);
    for (const chunk of chunks || []) {
      const list = chunksByDoc.get(chunk.document_id) || [];
      list.push(chunk);
      chunksByDoc.set(chunk.document_id, list);
    }
  }

  return res.json({
    documents: docs.map((row) => serializeDocumentForClient(row, userId, chunksByDoc.get(row.id) || []))
  });
});

router.get('/documents/:id/content', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const { data: doc, error } = await db.from('study_ai_documents')
    .select('id,user_id,original_filename,mime_type,storage_path,checksum,file_size')
    .eq('id', req.params.id).eq('user_id', userId).maybeSingle();
  if (error) return res.status(503).json({ error: studyAiSchemaSetupMessage(error) || 'Could not load this document.' });
  if (!doc || doc.user_id !== userId || !doc.storage_path) return res.status(404).json({ error: 'This document is unavailable to this account.' });
  const { data: fileBlob, error: downloadError } = await db.storage.from(bucket).download(doc.storage_path);
  if (downloadError || !fileBlob) return res.status(404).json({ error: 'The original document file is unavailable.' });
  const safeName = String(doc.original_filename || 'study-document').replace(/[\r\n"\\]/g, '_').slice(0, 180);
  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(Buffer.from(await fileBlob.arrayBuffer()));
});

router.post('/documents', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const { document, fileBase64, conversationId } = req.body || {};

  if (!document || typeof fileBase64 !== 'string' || typeof document.name !== 'string') {
    return res.status(400).json({ error: 'A document and its original file are required.' });
  }

  const cleanB64 = fileBase64.replace(/^data:[^,]+,/, '');
  const binary = Buffer.from(cleanB64, 'base64');
  if (binary.toString('base64').replace(/=+$/, '') !== cleanB64.replace(/=+$/, '')) {
    return res.status(400).json({ error: 'Uploaded file encoding is invalid.' });
  }

  const ext = String(document.name).split('.').pop()?.toLowerCase() || '';
  const mime = String(document.mimeType || document.type || mimeFromExtension(ext)).slice(0, 120);
  const validationError = validateFileBuffer(document.name, mime, binary);
  if (validationError) {
    return res.status(validationError.includes('25 MB') ? 413 : 415).json({ error: validationError });
  }

  const checksum = createHash('sha256').update(binary).digest('hex');

  // If caller passed a conversationId, verify ownership early so unauthorized attachment never proceeds
  if (typeof conversationId === 'string' && conversationId) {
    const convCheck = await ensureConversationOwnership(db, userId, conversationId);
    if (!convCheck.ok) return res.status(convCheck.status).json({ error: convCheck.error });
  }

  let existing: any = null;
  let lookupError: any = null;
  ({ data: existing, error: lookupError } = await db
    .from('study_ai_documents')
    .select('id,original_filename,mime_type,file_size,extraction_status,extraction_version,page_count,pages_data,extraction_report')
    .eq('user_id', userId)
    .eq('checksum', checksum)
    .maybeSingle());

  if (lookupError && isMissingV2RelationOrColumn(lookupError)) {
    const legacyLookup = await db.from('study_ai_documents')
      .select('id,original_filename,mime_type,file_size,extraction_status,extraction_version,page_count')
      .eq('user_id', userId).eq('checksum', checksum).maybeSingle();
    existing = legacyLookup.data;
    lookupError = legacyLookup.error;
  }

  if (lookupError) {
    return res.status(503).json({ error: studyAiSchemaSetupMessage(lookupError) || `Could not check document status: ${lookupError.message}` });
  }

  // Parse on server if pages weren't supplied or if an existing record used an older extractor version
  let parsedPages: any[] = Array.isArray(document.pages) ? document.pages : [];
  let parsedStructure = document.parsedStructure || {};
  const existingIsCurrent = Boolean(existing && Number(existing.extraction_version || 1) >= CURRENT_EXTRACTION_VERSION && existing.extraction_status !== 'failed');
  if (!parsedPages.length && existingIsCurrent && Array.isArray(existing.pages_data) && existing.pages_data.length) {
    parsedPages = existing.pages_data;
    parsedStructure = { ...parsedStructure, extractionVersion: existing.extraction_version, report: existing.extraction_report || {}, extractionStatus: existing.extraction_status };
  }
  const needsServerParse =
    !parsedPages.length ||
    !existing ||
    Number(existing?.extraction_version || 1) < CURRENT_EXTRACTION_VERSION ||
    existing?.extraction_status === 'failed';

  if (needsServerParse && !parsedPages.length) {
    try {
      const parsed = await parseAcademicDocument({ fileName: document.name, fileType: ext, buffer: binary, studentId: userId });
      parsedPages = parsed.pages;
      parsedStructure = parsed.parsedStructure;
    } catch (err: any) {
      return res.status(422).json({ error: err?.message || `Could not extract readable content from ${document.name}.` });
    }
  }

  if (existing) {
    const { count, error: countError } = await db
      .from('study_ai_document_chunks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('document_id', existing.id);
    if (countError) return res.status(503).json({ error: 'Existing document index could not be checked.' });

    const shouldUpgradeExisting =
      !count ||
      existing.extraction_status === 'failed' ||
      Number(existing.extraction_version || 1) < CURRENT_EXTRACTION_VERSION;

    let finalStatus = existing.extraction_status;
    let finalPageCount = existing.page_count;

    if (shouldUpgradeExisting) {
      // Re-parse using v2 server intelligence if the supplied pages were from an old/incomplete parse
      if (Number(parsedStructure?.extractionVersion || 1) < CURRENT_EXTRACTION_VERSION) {
        try {
          const reparsed = await parseAcademicDocument({
            fileName: document.name,
            fileType: ext,
            buffer: binary,
            studentId: userId,
            docId: existing.id
          });
          parsedPages = reparsed.pages;
          parsedStructure = reparsed.parsedStructure;
        } catch {
          // Keep incoming parsedPages if re-parse failed
        }
      }

      const chunks = await replaceDocumentChunks(db, userId, existing.id, parsedPages, ext);
      finalStatus = chunks.length ? dbStatusForExtraction(parsedStructure?.extractionStatus) : 'failed';
      finalPageCount = Math.max(parsedPages.length, Number(document.pageCount) || 0, 1);

      const updateV2 = await db
        .from('study_ai_documents')
        .update({
          extraction_status: finalStatus,
          extraction_version: CURRENT_EXTRACTION_VERSION,
          page_count: finalPageCount,
          extraction_report: parsedStructure?.report || {},
          pages_data: parsedPages.map(({ images: _img, ...rest }) => rest),
          updated_at: new Date().toISOString()
        })
        .eq('user_id', userId)
        .eq('id', existing.id);

      if (updateV2.error && isMissingV2RelationOrColumn(updateV2.error)) {
        await db
          .from('study_ai_documents')
          .update({
            extraction_status: finalStatus,
            extraction_version: CURRENT_EXTRACTION_VERSION,
            page_count: finalPageCount
          })
          .eq('user_id', userId)
          .eq('id', existing.id);
      }
    }

    if (typeof conversationId === 'string' && conversationId) {
      await attachDocumentsToConversationRecord(db, userId, conversationId, [existing.id]);
    }

    return res.json({
      documentId: existing.id,
      duplicate: true,
      upgraded: shouldUpgradeExisting,
      status: finalStatus,
      pageCount: finalPageCount,
      pages: parsedPages,
      parsedStructure
    });
  }

  const id = randomUUID();
  const storagePath = `${userId}/${id}/original`;
  const storageError = await storeVerifiedFile(db, bucket, storagePath, binary, mime);
  if (storageError) {
    return res.status(storageError.category === 'STORAGE_TIMEOUT' ? 504 : 502).json({
      error: 'Private file storage could not complete. Please retry your upload.',
      ...storageError
    });
  }

  const chunks = splitDocumentIntoChunks(parsedPages, {
    documentId: id,
    studentId: userId,
    sourceType: ext,
    extractionVersion: CURRENT_EXTRACTION_VERSION
  });
  const status = chunks.length ? dbStatusForExtraction(parsedStructure?.extractionStatus) : 'failed';
  const pageCount = Math.max(parsedPages.length, Number(document.pageCount) || 0, 1);

  const baseRecord = {
    id,
    user_id: userId,
    original_filename: String(document.name).slice(0, 255),
    mime_type: mime,
    file_size: binary.length,
    storage_path: storagePath,
    checksum,
    extraction_status: status,
    extraction_version: CURRENT_EXTRACTION_VERSION,
    page_count: pageCount
  };

  let insertError = (
    await db.from('study_ai_documents').insert({
      ...baseRecord,
      extraction_report: parsedStructure?.report || {},
      pages_data: parsedPages.map(({ images: _img, ...rest }) => rest),
      updated_at: new Date().toISOString()
    })
  ).error;

  if (insertError && isMissingV2RelationOrColumn(insertError)) {
    insertError = (await db.from('study_ai_documents').insert(baseRecord)).error;
  }

  if (insertError) {
    await db.storage.from(bucket).remove([storagePath]);
    return res.status(503).json({ error: `Document record could not be saved: ${insertError.message}` });
  }

  for (let offset = 0; offset < chunks.length; offset += 100) {
    const batch = chunks.slice(offset, offset + 100).map((chunk) => ({ ...chunk, document_id: id, user_id: userId }));
    const { error } = await db.from('study_ai_document_chunks').insert(batch);
    if (error) {
      await db.from('study_ai_documents').delete().eq('id', id).eq('user_id', userId);
      await db.storage.from(bucket).remove([storagePath]);
      return res.status(503).json({ error: `Document indexing failed: ${error.message}` });
    }
  }

  if (typeof conversationId === 'string' && conversationId) {
    await attachDocumentsToConversationRecord(db, userId, conversationId, [id]);
  }

  return res.json({
    documentId: id,
    status,
    pageCount,
    chunkCount: chunks.length,
    pages: parsedPages,
    parsedStructure
  });
});

router.post('/documents/:id/reprocess', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const docId = String(req.params.id || '');
  if (!UUID_REGEX.test(docId)) return res.status(400).json({ error: 'Invalid document ID.' });

  const { data: doc, error: lookupError } = await db
    .from('study_ai_documents')
    .select('id,user_id,original_filename,mime_type,storage_path,checksum,file_size')
    .eq('id', docId)
    .maybeSingle();

  if (lookupError) return res.status(503).json({ error: 'Document lookup failed.' });
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (doc.user_id !== userId) return res.status(403).json({ error: 'You do not have permission to reprocess this document.' });

  const { data: fileBlob, error: downloadError } = await db.storage.from(bucket).download(doc.storage_path);
  if (downloadError || !fileBlob) {
    const failure = storageFailure(downloadError, 'download');
    return res.status(failure.category === 'STORAGE_NOT_FOUND' ? 404 : 502).json({
      error: 'The original file could not be retrieved from private storage. Please retry.',
      ...failure
    });
  }
  const buffer = Buffer.from(await fileBlob.arrayBuffer());
  if ((doc.file_size != null && buffer.length !== Number(doc.file_size)) ||
      (doc.checksum && fileDigest(buffer) !== doc.checksum)) {
    return res.status(502).json({ error: 'Stored document verification failed. Please retry later.', category: 'STORAGE_FETCH_FAILED', operation: 'verify' });
  }
  const parsed = await parseAcademicDocument({
    fileName: doc.original_filename,
    buffer,
    studentId: userId,
    docId: doc.id
  });

  const chunks = await replaceDocumentChunks(db, userId, doc.id, parsed.pages, parsed.type);
  const status = chunks.length ? dbStatusForExtraction(parsed.parsedStructure.extractionStatus) : 'failed';

  const updateV2 = await db
    .from('study_ai_documents')
    .update({
      extraction_status: status,
      extraction_version: CURRENT_EXTRACTION_VERSION,
      page_count: parsed.pageCount,
      extraction_report: parsed.parsedStructure.report,
      pages_data: parsed.pages.map(({ images: _img, ...rest }) => rest),
      extracted_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq('user_id', userId)
    .eq('id', doc.id);

  if (updateV2.error && isMissingV2RelationOrColumn(updateV2.error)) {
    await db
      .from('study_ai_documents')
      .update({
        extraction_status: status,
        extraction_version: CURRENT_EXTRACTION_VERSION,
        page_count: parsed.pageCount,
        extracted_at: new Date().toISOString()
      })
      .eq('user_id', userId)
      .eq('id', doc.id);
  }

  return res.json({
    documentId: doc.id,
    status,
    pageCount: parsed.pageCount,
    chunkCount: chunks.length,
    document: { ...parsed, id: doc.id, parsedStructure: { ...parsed.parsedStructure, cloudIndexed: true } }
  });
});

router.delete('/documents/:id', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const docId = String(req.params.id || '');
  if (!UUID_REGEX.test(docId)) return res.status(400).json({ error: 'Invalid document ID.' });

  const { data: doc, error: lookupError } = await db
    .from('study_ai_documents')
    .select('id,user_id,storage_path')
    .eq('id', docId)
    .maybeSingle();
  if (lookupError) return res.status(503).json({ error: 'Document lookup failed.' });
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (doc.user_id !== userId) return res.status(403).json({ error: 'You cannot delete another account’s document.' });

  const { error: deleteError } = await db.from('study_ai_documents').delete().eq('id', docId).eq('user_id', userId);
  if (deleteError) return res.status(503).json({ error: 'Could not delete the document record.' });
  if (doc.storage_path) await db.storage.from(bucket).remove([doc.storage_path]).catch(() => undefined);
  return res.json({ deleted: true });
});

router.post('/documents/index-text', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const document = req.body?.document;
  const conversationId = req.body?.conversationId;
  if (!document || typeof document.name !== 'string' || !Array.isArray(document.pages)) {
    return res.status(400).json({ error: 'A library document with extracted pages is required.' });
  }
  let pages = document.pages.filter(
    (page: any) => page && typeof (page.normalizedText || page.text) === 'string' && String(page.normalizedText || page.text).trim()
  );
  if (!pages.length && typeof document.extractedText === 'string' && document.extractedText.trim()) {
    pages = [{ pageNumber: 1, text: document.extractedText, citationLabel: 'Extracted text' }];
  }
  if (!pages.length) {
    return res.status(422).json({ error: 'This library item has no readable extracted text. Reattach the original file so Study AI can process it.' });
  }
  const textSize = pages.reduce((sum: number, page: any) => sum + Buffer.byteLength(String(page.normalizedText || page.text), 'utf8'), 0);
  if (textSize > 25 * 1024 * 1024) return res.status(413).json({ error: 'Extracted document text exceeds the 25 MB Study AI limit.' });
  const textFile = Buffer.from(
    pages
      .map((page: any) => `[${page.citationLabel || `Page ${Math.max(1, Number(page.pageNumber) || 1)}`}]\n${String(page.normalizedText || page.text).trim()}`)
      .join('\n\n'),
    'utf8'
  );
  const checksum = createHash('sha256').update(textFile).digest('hex');
  const { data: existing, error: lookupError } = await db
    .from('study_ai_documents')
    .select('id,extraction_status')
    .eq('user_id', userId)
    .eq('checksum', checksum)
    .maybeSingle();
  if (lookupError) {
    const setupMessage = studyAiSchemaSetupMessage(lookupError);
    return res.status(503).json({ error: setupMessage || `Could not check library document status (${lookupError.code || 'database error'}).` });
  }
  if (existing) {
    if (typeof conversationId === 'string' && conversationId) {
      const conv = await ensureConversationOwnership(db, userId, conversationId);
      if (conv.ok) await attachDocumentsToConversationRecord(db, userId, conversationId, [existing.id]);
    }
    return res.json({ documentId: existing.id, duplicate: true, status: existing.extraction_status });
  }

  const id = randomUUID();
  const storagePath = `${userId}/${id}/extracted-text`;
  const { error: uploadError } = await db.storage.from(bucket).upload(storagePath, textFile, { contentType: 'text/plain', upsert: false });
  if (uploadError) return res.status(502).json({ error: `Private document indexing failed: ${uploadError.message}` });
  const chunks = splitDocumentIntoChunks(pages, {
    documentId: id,
    studentId: userId,
    sourceType: String(document.type || 'txt'),
    extractionVersion: CURRENT_EXTRACTION_VERSION
  });
  const status = chunks.length ? dbStatusForExtraction(document.parsedStructure?.extractionStatus) : 'failed';
  const { error: insertError } = await db.from('study_ai_documents').insert({
    id,
    user_id: userId,
    original_filename: String(document.name).slice(0, 255),
    mime_type: 'text/plain',
    file_size: textFile.length,
    storage_path: storagePath,
    checksum,
    extraction_status: status,
    extraction_version: CURRENT_EXTRACTION_VERSION,
    page_count: Math.max(pages.length, Number(document.pageCount) || 0, 1)
  });
  if (insertError) {
    await db.storage.from(bucket).remove([storagePath]);
    return res.status(503).json({ error: `Library document could not be indexed (${insertError.code || 'database error'}).` });
  }
  for (let offset = 0; offset < chunks.length; offset += 100) {
    const batch = chunks.slice(offset, offset + 100).map((chunk) => ({ ...chunk, document_id: id, user_id: userId }));
    const { error } = await db.from('study_ai_document_chunks').insert(batch);
    if (error) {
      await db.from('study_ai_documents').delete().eq('id', id).eq('user_id', userId);
      await db.storage.from(bucket).remove([storagePath]);
      return res.status(503).json({ error: `Library document chunks could not be indexed (${error.code || 'database error'}).` });
    }
  }
  if (typeof conversationId === 'string' && conversationId) {
    const conv = await ensureConversationOwnership(db, userId, conversationId);
    if (conv.ok) await attachDocumentsToConversationRecord(db, userId, conversationId, [id]);
  }
  return res.json({ documentId: id, status, pageCount: pages.length, chunkCount: chunks.length });
});

router.post('/conversations', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : randomUUID();
  const title = typeof req.body?.title === 'string' ? req.body.title : 'New conversation';
  const check = await ensureConversationOwnership(db, userId, conversationId, title);
  if (!check.ok) return res.status(check.status).json({ error: check.error });
  return res.json({ conversationId, title: check.existingTitle || title });
});

router.patch('/conversations/:id', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const conversationId = String(req.params.id || '');
  const title = String(req.body?.title || '').trim().slice(0, 100);
  if (!UUID_REGEX.test(conversationId) || !title) {
    return res.status(400).json({ error: 'Valid conversation ID and title are required.' });
  }
  const { data: existing } = await db.from('study_ai_conversations').select('user_id').eq('id', conversationId).maybeSingle();
  if (!existing) return res.status(404).json({ error: 'Conversation not found.' });
  if (existing.user_id !== userId) return res.status(403).json({ error: 'This conversation belongs to another account.' });

  const { error } = await db
    .from('study_ai_conversations')
    .update({ title, updated_at: new Date().toISOString() })
    .eq('id', conversationId)
    .eq('user_id', userId);
  if (error) return res.status(503).json({ error: 'Could not rename conversation.' });
  return res.json({ conversationId, title });
});

router.delete('/conversations/:id', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const conversationId = String(req.params.id || '');
  if (!UUID_REGEX.test(conversationId)) return res.status(400).json({ error: 'Invalid conversation ID.' });

  const { data: existing } = await db.from('study_ai_conversations').select('user_id').eq('id', conversationId).maybeSingle();
  if (!existing) return res.json({ deleted: true });
  if (existing.user_id !== userId) return res.status(403).json({ error: 'This conversation belongs to another account.' });

  const { error } = await db.from('study_ai_conversations').delete().eq('id', conversationId).eq('user_id', userId);
  if (error) return res.status(503).json({ error: 'Could not delete conversation.' });
  return res.json({ deleted: true });
});

router.post('/conversations/:id/attachments', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const conversationId = String(req.params.id || '');
  const rawIds: unknown[] = Array.isArray(req.body?.documentIds)
    ? req.body.documentIds
    : typeof req.body?.documentId === 'string'
      ? [req.body.documentId]
      : [];
  const documentIds: string[] = Array.from(new Set(rawIds.filter((id: unknown): id is string => typeof id === 'string'))).slice(0, 5);
  if (!documentIds.length) return res.status(400).json({ error: 'At least one document ID is required.' });

  const convCheck = await ensureConversationOwnership(db, userId, conversationId, req.body?.title);
  if (!convCheck.ok) return res.status(convCheck.status).json({ error: convCheck.error });

  const attachResult = await attachDocumentsToConversationRecord(db, userId, conversationId, documentIds);
  if (!attachResult.ok) return res.status(attachResult.status).json({ error: attachResult.error });
  if (!attachResult.persistedV2) {
    return res.status(503).json({ error: 'Conversation document links require the Study AI v2 migration. Apply supabase/migrations/20261126000000_study_ai_v2.sql to the configured Supabase project.' });
  }

  return res.json({ attached: true, conversationId, documentIds, persistedV2: attachResult.persistedV2 });
});

router.delete('/conversations/:id/attachments/:documentId', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const conversationId = String(req.params.id || '');
  const documentId = String(req.params.documentId || '');
  if (!UUID_REGEX.test(conversationId) || !UUID_REGEX.test(documentId)) {
    return res.status(400).json({ error: 'Valid conversation and document IDs are required.' });
  }

  const { data: existing } = await db.from('study_ai_conversations').select('user_id').eq('id', conversationId).maybeSingle();
  if (existing && existing.user_id !== userId) {
    return res.status(403).json({ error: 'This conversation belongs to another account.' });
  }

  await db
    .from('study_ai_conversation_documents')
    .delete()
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .eq('document_id', documentId);

  await db
    .from('study_ai_attachments')
    .delete()
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .eq('document_id', documentId);

  return res.json({ detached: true });
});

router.post('/messages', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const { conversationId, messageId, role, content, attachmentIds = [], title } = req.body || {};
  if (
    typeof conversationId !== 'string' ||
    !UUID_REGEX.test(conversationId) ||
    typeof messageId !== 'string' ||
    !UUID_REGEX.test(messageId) ||
    !['user', 'assistant'].includes(role) ||
    typeof content !== 'string' ||
    content.length > 100_000 ||
    !Array.isArray(attachmentIds) ||
    attachmentIds.length > 5
  ) {
    return res.status(400).json({ error: 'Invalid Study AI message.' });
  }

  const convCheck = await ensureConversationOwnership(
    db,
    userId,
    conversationId,
    title || content.slice(0, 72) || 'New conversation'
  );
  if (!convCheck.ok) return res.status(convCheck.status).json({ error: convCheck.error });

  const ids = [...new Set(attachmentIds.filter((id: unknown): id is string => typeof id === 'string'))];
  if (ids.length) {
    const { data: owned, error } = await db.from('study_ai_documents').select('id').eq('user_id', userId).in('id', ids);
    if (error) {
      return res.status(503).json({ error: studyAiSchemaSetupMessage(error) || `Attachment ownership could not be verified (${error.code || 'database error'}).` });
    }
    if ((owned || []).length !== ids.length) {
      return res.status(403).json({ error: 'One or more attachments are unavailable to this account.' });
    }
  }

  const { data: existingMessage, error: messageLookupError } = await db
    .from('study_ai_messages')
    .select('user_id,conversation_id')
    .eq('id', messageId)
    .maybeSingle();
  if (messageLookupError) return res.status(503).json({ error: 'Message ownership could not be verified.' });
  if (existingMessage && (existingMessage.user_id !== userId || existingMessage.conversation_id !== conversationId)) {
    return res.status(403).json({ error: 'This message ID is already associated with another account or conversation.' });
  }

  if (title) {
    await db
      .from('study_ai_conversations')
      .update({
        title: String(convCheck.existingTitle === 'New conversation' ? title : convCheck.existingTitle || title).slice(0, 100),
        updated_at: new Date().toISOString()
      })
      .eq('id', conversationId)
      .eq('user_id', userId);
  }

  const messageRow = { id: messageId, conversation_id: conversationId, user_id: userId, role, content };
  const { error: messageError } = existingMessage
    ? await db.from('study_ai_messages').update(messageRow).eq('id', messageId).eq('conversation_id', conversationId).eq('user_id', userId)
    : await db.from('study_ai_messages').insert(messageRow);
  if (messageError) return res.status(503).json({ error: 'Message could not be saved.' });

  await db.from('study_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId).eq('user_id', userId);

  if (ids.length) {
    const rows = ids.map((documentId: string) => ({
      user_id: userId,
      conversation_id: conversationId,
      message_id: messageId,
      document_id: documentId
    }));
    const { error: attachError } = await db.from('study_ai_attachments').upsert(rows, { onConflict: 'message_id,document_id' });
    if (attachError) return res.status(503).json({ error: 'Attachment association could not be saved.' });
    await attachDocumentsToConversationRecord(db, userId, conversationId, ids);
  }

  return res.json({ saved: true });
});

router.post('/context', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';
  const ids = Array.isArray(req.body?.documentIds)
    ? [...new Set(req.body.documentIds.filter((id: unknown): id is string => typeof id === 'string'))].slice(0, 5)
    : [];
  const query = typeof req.body?.query === 'string' ? req.body.query.slice(0, 4000) : '';
  const targetPage = Number.isFinite(Number(req.body?.targetPage)) ? Number(req.body.targetPage) : undefined;
  const rawBoundary = req.body?.readingBoundary;
  const readingBoundary = rawBoundary && typeof rawBoundary.documentId === 'string' && ids.includes(rawBoundary.documentId)
    && Number.isInteger(rawBoundary.pageNumber) && rawBoundary.pageNumber >= 1
    ? { documentId: rawBoundary.documentId as string, pageNumber: Math.min(10000, rawBoundary.pageNumber as number) }
    : undefined;

  if (!ids.length) return res.json({ passages: [] });
  if (!conversationId || !UUID_REGEX.test(conversationId)) {
    return res.status(400).json({ error: 'Valid conversation ID is required for document retrieval.' });
  }

  // 1. Verify conversation belongs to this authenticated user
  const { data: convRow, error: convLookupError } = await db
    .from('study_ai_conversations')
    .select('id,user_id')
    .eq('id', conversationId)
    .maybeSingle();
  if (convLookupError) {
    return res.status(503).json({ error: studyAiSchemaSetupMessage(convLookupError) || 'Conversation ownership could not be verified.' });
  }
  if (!convRow) {
    return res.status(403).json({ error: 'This conversation does not exist for the signed-in account. Save or attach it before retrieving documents.' });
  }
  if (convRow && convRow.user_id !== userId) {
    return res.status(403).json({ error: 'This conversation belongs to another account.' });
  }

  // 2. Verify every requested document belongs to this authenticated user
  const { data: docs, error: docError } = await db
    .from('study_ai_documents')
    .select('id,original_filename,mime_type,page_count,extraction_status,extraction_version')
    .eq('user_id', userId)
    .in('id', ids);
  if (docError) {
    return res.status(503).json({ error: studyAiSchemaSetupMessage(docError) || `Document ownership could not be verified (${docError.code || 'database error'}).` });
  }
  if ((docs || []).length !== ids.length) {
    return res.status(403).json({ error: 'One or more documents are not available to this account.' });
  }

  // 3. Verify conversation-to-document attachment across both v2 conversation links and v1 message attachments
  const attachedSet = new Set<string>();
  const v2Links = await db
    .from('study_ai_conversation_documents')
    .select('document_id')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .in('document_id', ids);
  if (!v2Links.error) {
    for (const row of v2Links.data || []) attachedSet.add(row.document_id);
  } else if (!isMissingV2RelationOrColumn(v2Links.error)) {
    return res.status(503).json({ error: `Conversation attachment links could not be verified (${v2Links.error.code || 'database error'}).` });
  }

  if (attachedSet.size !== ids.length) {
    const v1Links = await db
      .from('study_ai_attachments')
      .select('document_id')
      .eq('user_id', userId)
      .eq('conversation_id', conversationId)
      .in('document_id', ids);
    if (v1Links.error) {
      return res.status(503).json({ error: studyAiSchemaSetupMessage(v1Links.error) || `Conversation attachment links could not be verified (${v1Links.error.code || 'database error'}).` });
    }
    const missingInV2: string[] = [];
    for (const row of v1Links.data || []) {
      if (!attachedSet.has(row.document_id)) missingInV2.push(row.document_id);
      attachedSet.add(row.document_id);
    }
    if (missingInV2.length && !v2Links.error) {
      await attachDocumentsToConversationRecord(db, userId, conversationId, missingInV2).catch(() => undefined);
    }
  }

  if (attachedSet.size !== ids.length) {
    return res.status(403).json({ error: 'A requested document is not attached to this conversation.' });
  }

  // 4. Retrieve all indexed chunks for attached documents and run hybrid retrieval
  const { data, error } = await db
    .from('study_ai_document_chunks')
    .select('document_id,content,page_number,section_title,metadata,chunk_index')
    .eq('user_id', userId)
    .in('document_id', ids)
    .order('document_id')
    .order('page_number')
    .order('chunk_index')
    .limit(5000);

  if (error) {
    return res.status(503).json({ error: studyAiSchemaSetupMessage(error) || `Document context is unavailable (${error.code || 'database error'}).` });
  }

  const docMap = new Map((docs || []).map((doc) => [doc.id, doc]));
  const candidates: RetrievalCandidate[] = (data || []).map((chunk) => {
    const doc = docMap.get(chunk.document_id);
    const title = doc?.original_filename || 'Document';
    const ext = title.split('.').pop()?.toLowerCase() || 'document';
    return {
      docId: chunk.document_id,
      docTitle: title,
      sourceType: ext,
      pageNumber: Math.max(1, Number(chunk.page_number) || 1),
      chunkIndex: Number(chunk.chunk_index) || 0,
      sectionTitle: chunk.section_title || undefined,
      citationLabel: chunk.metadata?.citationLabel || `${ext === 'pptx' ? 'Slide' : 'Page'} ${chunk.page_number || 1}`,
      content: String(chunk.content || ''),
      metadata: chunk.metadata || {}
    };
  });

  const boundedCandidates = readingBoundary
    ? candidates.filter((candidate) => candidate.docId !== readingBoundary.documentId || candidate.pageNumber <= readingBoundary.pageNumber)
    : candidates;
  const passages = retrieveHybridPassages(boundedCandidates, query, { maxPassages: 24, targetPage });
  return res.json({
    passages,
    documents: (docs || []).map((d) => ({
      id: d.id,
      name: d.original_filename,
      pageCount: d.page_count,
      extractionStatus: uiStatusForDb(d.extraction_status),
      extractionVersion: d.extraction_version
    }))
  });
});

router.get('/knowledge-graph', async (req: UserRequest, res: Response) => {
  const userId = req.studyUserId!; const db = req.studyDb!;
  const [nodes, edges, evidence] = await Promise.all([
    db.from('nexora_knowledge_nodes').select('id,label,normalized_label,node_type,course_id,definition,confidence,verification_status,model_version,created_at,updated_at').eq('user_id',userId).order('label').limit(500),
    db.from('nexora_knowledge_edges').select('id,from_node_id,to_node_id,relation_type,confidence,verification_status,created_at').eq('user_id',userId).limit(1000),
    db.from('nexora_knowledge_evidence').select('id,node_id,edge_id,document_id,source_chunk_id,page_number,citation,passage,extraction_method,confidence,source_version,verification_status,created_at').eq('user_id',userId).limit(2000)
  ]);
  const failure = nodes.error || edges.error || evidence.error;
  if (failure) return res.status(503).json({ error: 'Knowledge Graph is not ready. Apply supabase/migrations/20261202143000_knowledge_graph.sql.' });
  return res.json({ nodes: nodes.data || [], edges: edges.data || [], evidence: evidence.data || [] });
});

router.post('/knowledge-graph/ingest', async (req: UserRequest, res: Response) => {
  const userId = req.studyUserId!; const db = req.studyDb!; const documentId = String(req.body?.documentId || '');
  if (!UUID_REGEX.test(documentId)) return res.status(400).json({ error: 'A cloud-indexed source document is required.' });
  const { data: doc, error: docError } = await db.from('study_ai_documents').select('id,extraction_version,extraction_status').eq('id',documentId).eq('user_id',userId).maybeSingle();
  if (docError || !doc) return res.status(404).json({ error: 'Source document not found for this account.' });
  if (doc.extraction_status === 'failed') return res.status(409).json({ error: 'This source has no usable extraction for graph evidence.' });
  const inputs = Array.isArray(req.body?.nodes) ? req.body.nodes.slice(0,30) : []; const edgeInputs = Array.isArray(req.body?.edges) ? req.body.edges.slice(0,50) : [];
  if (!inputs.length) return res.status(400).json({ error: 'No evidence-backed concepts were supplied.' });
  const pages = [...new Set([...inputs,...edgeInputs].map((item: any) => Number(item?.pageNumber)).filter((page: number) => Number.isInteger(page)&&page>0))];
  const chunkResult = await db.from('study_ai_document_chunks').select('id,page_number,content,section_title').eq('document_id',documentId).eq('user_id',userId).in('page_number',pages).limit(1000);
  if (chunkResult.error) return res.status(503).json({ error: 'Could not verify source passages for graph evidence.' });
  const chunks = chunkResult.data || []; const sourceFor = (page:number,quote:string) => chunks.find((chunk:any) => chunk.page_number===page&&String(chunk.content||'').toLocaleLowerCase().includes(quote.toLocaleLowerCase().trim()));
  const nodes = inputs.flatMap((item:any) => { const label=typeof item?.label==='string'?item.label.trim().slice(0,120):''; const type=item?.type as KnowledgeNodeType; const page=Number(item?.pageNumber); const quote=typeof item?.quote==='string'?item.quote.trim().slice(0,1200):''; const source=sourceFor(page,quote); if(!label||!KNOWLEDGE_NODE_TYPES.includes(type)||!source)return[]; return [{label,type,page,quote,source,definition:typeof item.definition==='string'?item.definition.trim().slice(0,700):null,confidence:Math.max(0,Math.min(1,Number(item.confidence)||0.5))}]; });
  if (!nodes.length) return res.status(422).json({ error: 'The supplied quotations could not be matched to this owner’s indexed document.' });
  const idByLabel=new Map<string,string>(); const savedNodes:any[]=[]; const evidenceRows:any[]=[]; const version=Number(doc.extraction_version)||1;
  for(const item of nodes){const normalized=normalizeKnowledgeLabel(item.label); const key=canonicalKnowledgeKey(item.type,item.label);const existing=await db.from('nexora_knowledge_nodes').select('verification_status').eq('user_id',userId).eq('canonical_key',key).maybeSingle();if(existing.error)return res.status(503).json({error:'Could not check the existing graph concept.'});const status=existing.data?.verification_status||'candidate'; const result=await db.from('nexora_knowledge_nodes').upsert({user_id:userId,canonical_key:key,label:item.label,normalized_label:normalized,node_type:item.type,definition:item.definition,confidence:item.confidence,verification_status:status,model_version:'kg-v1',updated_at:new Date().toISOString()},{onConflict:'user_id,canonical_key'}).select('id,label,normalized_label,node_type,course_id,definition,confidence,verification_status,model_version,created_at,updated_at').single(); if(result.error||!result.data)return res.status(503).json({error:'Could not save a graph concept.'}); idByLabel.set(normalized,result.data.id); savedNodes.push(result.data); evidenceRows.push({user_id:userId,node_id:result.data.id,edge_id:null,document_id:documentId,source_chunk_id:item.source.id,page_number:item.page,citation:item.source.section_title?`${item.source.section_title} · Page ${item.page}`:`Page ${item.page}`,passage:item.quote,extraction_method:'llm_rag',confidence:item.confidence,source_version:version,verification_status:status,source_key:`${documentId}:${version}:${item.source.id}:node:${result.data.id}`});}
  const savedEdges:any[]=[];
  for(const item of edgeInputs){const fromLabel=normalizeKnowledgeLabel(String(item?.from||''));const toLabel=normalizeKnowledgeLabel(String(item?.to||''));const from=idByLabel.get(fromLabel);const to=idByLabel.get(toLabel);const relation=item?.relation as KnowledgeRelation;const page=Number(item?.pageNumber);const quote=typeof item?.quote==='string'?item.quote.trim().slice(0,1200):'';const source=sourceFor(page,quote);if(!from||!to||from===to||!KNOWLEDGE_RELATIONS.includes(relation)||!source)continue;const existing=await db.from('nexora_knowledge_edges').select('verification_status').eq('user_id',userId).eq('from_node_id',from).eq('to_node_id',to).eq('relation_type',relation).maybeSingle();if(existing.error)return res.status(503).json({error:'Could not check the existing graph relationship.'});const status=existing.data?.verification_status||'candidate';const result=await db.from('nexora_knowledge_edges').upsert({user_id:userId,from_node_id:from,to_node_id:to,relation_type:relation,confidence:Math.max(0,Math.min(1,Number(item.confidence)||0.5)),verification_status:status,updated_at:new Date().toISOString()},{onConflict:'user_id,from_node_id,to_node_id,relation_type'}).select('id,from_node_id,to_node_id,relation_type,confidence,verification_status,created_at').single();if(result.error||!result.data)return res.status(503).json({error:'Could not save a graph relationship.'});savedEdges.push(result.data);evidenceRows.push({user_id:userId,node_id:null,edge_id:result.data.id,document_id:documentId,source_chunk_id:source.id,page_number:page,citation:source.section_title?`${source.section_title} · Page ${page}`:`Page ${page}`,passage:quote,extraction_method:'llm_rag',confidence:Math.max(0,Math.min(1,Number(item.confidence)||0.5)),source_version:version,verification_status:status,source_key:`${documentId}:${version}:${source.id}:edge:${result.data.id}`});}
  const evidenceResult=await db.from('nexora_knowledge_evidence').upsert(evidenceRows,{onConflict:'user_id,source_key',ignoreDuplicates:true});
  if(evidenceResult.error)return res.status(503).json({error:'Graph records were saved but source evidence could not be stored.'});
  const {error:staleError}=await db.from('nexora_knowledge_evidence').delete().eq('user_id',userId).eq('document_id',documentId).neq('source_version',version); if(staleError)console.warn('[KnowledgeGraph] stale evidence cleanup deferred:',staleError.message);
  return res.status(201).json({nodes:savedNodes.length,edges:savedEdges.length,evidence:evidenceRows.length,sourceVersion:version});
});

router.patch('/knowledge-graph/review/:kind/:id', async (req: UserRequest, res: Response) => {
  const table=req.params.kind==='node'?'nexora_knowledge_nodes':req.params.kind==='edge'?'nexora_knowledge_edges':''; const status=req.body?.status;
  if(!table||!UUID_REGEX.test(req.params.id)||!['candidate','verified','rejected'].includes(status))return res.status(400).json({error:'Invalid graph review change.'});
  const {data,error}=await req.studyDb!.from(table).update({verification_status:status,updated_at:new Date().toISOString()}).eq('user_id',req.studyUserId!).eq('id',req.params.id).select('id,verification_status').maybeSingle();
  if(error||!data)return res.status(404).json({error:'Knowledge Graph item not found for this account.'});
  await req.studyDb!.from('nexora_knowledge_evidence').update({verification_status:status}).eq(req.params.kind==='node'?'node_id':'edge_id',req.params.id).eq('user_id',req.studyUserId!);
  return res.json({item:data});
});

router.post('/knowledge-graph/retrieve', async (req: UserRequest, res: Response) => {
  const query=typeof req.body?.query==='string'?req.body.query.trim().slice(0,1000):'';
  if(!shouldUseKnowledgeGraph(query))return res.json({useGraph:false,reason:'Ordinary passage retrieval is better for this question.'});
  const db=req.studyDb!;const userId=req.studyUserId!;const [nodes,edges]=await Promise.all([db.from('nexora_knowledge_nodes').select('id,label,node_type,definition,confidence').eq('user_id',userId).eq('verification_status','verified').limit(500),db.from('nexora_knowledge_edges').select('id,from_node_id,to_node_id,relation_type,confidence').eq('user_id',userId).eq('verification_status','verified').limit(1000)]);
  if(nodes.error||edges.error)return res.status(503).json({error:'Knowledge Graph retrieval is unavailable.'});
  const tokens=normalizeKnowledgeLabel(query).split(' ').filter((token)=>token.length>3);const matched=(nodes.data||[]).filter((node:any)=>tokens.some((token)=>`${node.label} ${node.definition||''}`.toLocaleLowerCase().includes(token))).slice(0,10);const seedIds=new Set(matched.map((node:any)=>node.id));
  // Bounded two-hop expansion follows only student-reviewed prerequisite/concept relations.
  // Ordinary passage lookup remains in RAG; this graph path is for relationship questions.
  const adjacency = new Map<string, any[]>(); for (const edge of edges.data||[]) { if (!/prerequisite|related|part_of|depends_on|example_of/i.test(edge.relation_type)) continue; adjacency.set(edge.from_node_id,[...(adjacency.get(edge.from_node_id)||[]),edge]); adjacency.set(edge.to_node_id,[...(adjacency.get(edge.to_node_id)||[]),edge]); }
  const allIds=new Set(seedIds);const selectedEdges=new Map<string,any>();let frontier=new Set(seedIds);
  for(let depth=0;depth<2&&selectedEdges.size<80;depth++){const next=new Set<string>();for(const id of frontier){for(const edge of adjacency.get(id)||[]){if(selectedEdges.has(edge.id))continue;selectedEdges.set(edge.id,edge);const other=edge.from_node_id===id?edge.to_node_id:edge.from_node_id;if(!allIds.has(other)&&allIds.size<30){allIds.add(other);next.add(other);}}if(selectedEdges.size>=80)break;}frontier=next;if(!frontier.size)break;}
  const relatedEdges=[...selectedEdges.values()];
  const allNodes=(nodes.data||[]).filter((node:any)=>allIds.has(node.id));if(!allIds.size)return res.json({useGraph:true,nodes:[],edges:[],evidence:[]});const edgeIds=new Set(relatedEdges.map((edge:any)=>edge.id));const evidenceQuery=db.from('nexora_knowledge_evidence').select('node_id,edge_id,document_id,page_number,citation,passage,confidence,source_version').eq('user_id',userId).eq('verification_status','verified').limit(2000);
  const evidence=await evidenceQuery;if(evidence.error)return res.status(503).json({error:'Could not load graph evidence.'});const relevant=(evidence.data||[]).filter((item:any)=>(item.node_id&&allIds.has(item.node_id))||(item.edge_id&&edgeIds.has(item.edge_id))).slice(0,100);return res.json({useGraph:true,nodes:allNodes,edges:relatedEdges,evidence:relevant});
});

router.get('/study-sessions/active', async (req: UserRequest, res: Response) => {
  const { data, error } = await req.studyDb!.from('student_learning_sessions').select('*')
    .eq('user_id', req.studyUserId!).eq('activity_type', 'study_locker').in('status', ['planned', 'running', 'paused', 'interrupted']).order('started_at', { ascending: false }).limit(1).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not load the active study commitment.' });
  return res.json({ session: data || null });
});

router.post('/study-sessions', async (req: UserRequest, res: Response) => {
  const input = req.body || {};
  const idempotencyKey = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.slice(0, 120) : '';
  const goal = typeof input.goal === 'string' ? input.goal.trim().slice(0, 240) : '';
  const plannedMinutes = Number(input.plannedMinutes);
  if (!idempotencyKey || !goal || !Number.isInteger(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 360) return res.status(400).json({ error: 'A goal and valid planned duration are required.' });
  const { data: active, error: lookupError } = await req.studyDb!.from('student_learning_sessions').select('*').eq('user_id', req.studyUserId!).eq('activity_type', 'study_locker').in('status', ['planned', 'running', 'paused', 'interrupted']).limit(1).maybeSingle();
  if (lookupError) return res.status(500).json({ error: 'Could not verify the active commitment.' });
  if (active) return res.status(409).json({ error: 'Finish or cancel your current commitment before starting another.', session: active });
  const id = `locker_${idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const now = new Date().toISOString();
  const row = { id, user_id: req.studyUserId!, activity_type: 'study_locker', status: 'running', started_at: now, ended_at: null, active_seconds: 0, pause_duration_seconds: 0, course_id: typeof input.courseId === 'string' ? input.courseId.slice(0, 120) : null, topic_id: typeof input.topic === 'string' ? input.topic.slice(0, 160) : null, time_zone: typeof input.timeZone === 'string' ? input.timeZone.slice(0, 80) : 'UTC', session_metadata: { goal, plannedMinutes, difficulty: ['easy','medium','hard'].includes(input.difficulty) ? input.difficulty : 'medium', materials: Array.isArray(input.materials) ? input.materials.filter((item: unknown) => typeof item === 'string').slice(0, 12) : [], mode: ['standard','workspace','immersive'].includes(input.mode) ? input.mode : 'standard', guardian: Boolean(input.guardian), pomodoroPreset: typeof input.pomodoroPreset === 'string' ? input.pomodoroPreset.slice(0, 40) : null, commitmentOutcome: null, learningOutcome: null } };
  const { data, error } = await req.studyDb!.from('student_learning_sessions').insert(row).select('*').single();
  if (error) return res.status(error.code === '23505' ? 409 : 500).json({ error: error.code === '23505' ? 'This commitment was already started.' : 'Could not start the commitment.' });
  return res.status(201).json({ session: data });
});

router.patch('/study-sessions/:id/transition', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!; const userId = req.studyUserId!; const { data: current, error } = await db.from('student_learning_sessions').select('*').eq('id', req.params.id).eq('user_id', userId).maybeSingle();
  if (error || !current) return res.status(404).json({ error: 'Study commitment not found.' });
  const next = req.body?.status;
  if (!isLockerTransitionAllowed(current.status, next)) return res.status(409).json({ error: 'That study commitment transition is not allowed.', status: current.status });
  const now = new Date().toISOString(); const metadata = { ...(current.session_metadata || {}) };
  let pauseDurationSeconds = Number(current.pause_duration_seconds) || 0;
  if (next === 'paused' || next === 'interrupted') metadata.pauseStartedAt = now;
  if (next === 'running' && ['paused', 'interrupted'].includes(current.status)) {
    pauseDurationSeconds = lockerPauseDuration(pauseDurationSeconds, metadata.pauseStartedAt, Date.now());
    delete metadata.pauseStartedAt;
  }
  if (['completed','cancelled','failed'].includes(next)) { metadata.commitmentOutcome = next === 'completed' ? 'completed' : next; metadata.learningOutcome = typeof req.body.learningOutcome === 'string' ? req.body.learningOutcome.slice(0, 40) : 'not_assessed'; metadata.reflection = typeof req.body.reflection === 'string' ? req.body.reflection.slice(0, 800) : ''; metadata.nextAction = typeof req.body.nextAction === 'string' ? req.body.nextAction.slice(0, 240) : ''; delete metadata.pauseStartedAt; }
  if (typeof req.body.evidence === 'object' && req.body.evidence) metadata.evidence = Object.fromEntries(Object.entries(req.body.evidence).filter(([, value]) => typeof value === 'string').slice(0, 12));
  const patch: Record<string, unknown> = { status: next, session_metadata: metadata, updated_at: now };
  if (['completed','cancelled','failed'].includes(next)) patch.ended_at = now;
  if (typeof req.body.activeSeconds === 'number' && Number.isFinite(req.body.activeSeconds)) patch.active_seconds = clampLockerActiveSeconds(req.body.activeSeconds);
  patch.pause_duration_seconds = Math.max(0, Math.min(21600, pauseDurationSeconds));
  const { data, error: updateError } = await db.from('student_learning_sessions').update(patch).eq('id', req.params.id).eq('user_id', userId).eq('status', current.status).select('*').maybeSingle();
  if (updateError) return res.status(500).json({ error: 'Could not save the commitment transition.' });
  if (!data) return res.status(409).json({ error: 'The commitment changed in another tab. Reload its current state.' });
  return res.json({ session: data });
});

router.get('/conversations', async (req: UserRequest, res: Response) => {
  const db = req.studyDb!;
  const userId = req.studyUserId!;
  const { data, error } = await db
    .from('study_ai_conversations')
    .select('id,title,created_at,updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(50);

  if (error) {
    return res.status(503).json({ error: studyAiSchemaSetupMessage(error) || 'Conversation history is unavailable.' });
  }

  const conversations = data || [];
  const ids = conversations.map((item) => item.id);
  if (!ids.length) return res.json({ conversations: [] });

  const [messageResult, attachmentResult, convDocsResult] = await Promise.all([
    db
      .from('study_ai_messages')
      .select('id,conversation_id,role,content,created_at')
      .eq('user_id', userId)
      .in('conversation_id', ids)
      .order('created_at')
      .limit(2000),
    db
      .from('study_ai_attachments')
      .select('conversation_id,message_id,document_id,study_ai_documents(id,original_filename,mime_type,file_size,page_count,extraction_status,extraction_version)')
      .eq('user_id', userId)
      .in('conversation_id', ids),
    db
      .from('study_ai_conversation_documents')
      .select('conversation_id,document_id,study_ai_documents(id,original_filename,mime_type,file_size,page_count,extraction_status,extraction_version)')
      .eq('user_id', userId)
      .in('conversation_id', ids)
  ]);

  if (messageResult.error || attachmentResult.error) {
    return res.status(503).json({ error: 'Conversation history is unavailable.' });
  }

  const messages = messageResult.data || [];
  const attachments = attachmentResult.data || [];
  const convDocs = convDocsResult.error ? [] : convDocsResult.data || [];

  // Load chunks for all referenced documents so reconstructed documents retain pages & titles
  const allDocIds = Array.from(
    new Set([
      ...attachments.map((a: any) => a.document_id).filter(Boolean),
      ...convDocs.map((c: any) => c.document_id).filter(Boolean)
    ])
  );
  const chunksByDoc = new Map<string, any[]>();
  // Conversation lists need document metadata and links, not their entire index.
  if (allDocIds.length && req.query.documentContent !== 'metadata') {
    const { data: chunkRows } = await db
      .from('study_ai_document_chunks')
      .select('document_id,chunk_index,page_number,section_title,content,metadata')
      .eq('user_id', userId)
      .in('document_id', allDocIds)
      .order('page_number')
      .order('chunk_index')
      .limit(4000);
    for (const chunk of chunkRows || []) {
      const list = chunksByDoc.get(chunk.document_id) || [];
      list.push(chunk);
      chunksByDoc.set(chunk.document_id, list);
    }
  }

  return res.json({
    conversations: conversations.map((conversation) => {
      const msgAttachments = attachments.filter((item: any) => item.conversation_id === conversation.id);
      const directLinks = convDocs.filter((item: any) => item.conversation_id === conversation.id);

      const uniqueDocsMap = new Map<string, any>();
      for (const link of [...directLinks, ...msgAttachments]) {
        const rawDoc = (link as any).study_ai_documents;
        if (rawDoc?.id && !uniqueDocsMap.has(rawDoc.id)) {
          uniqueDocsMap.set(rawDoc.id, serializeDocumentForClient(rawDoc, userId, chunksByDoc.get(rawDoc.id) || []));
        }
      }

      const uniqueDocuments = Array.from(uniqueDocsMap.values());
      return {
        id: conversation.id,
        title: conversation.title,
        updatedAt: conversation.updated_at,
        documentIds: uniqueDocuments.map((d) => d.id),
        documents: uniqueDocuments,
        messages: messages
          .filter((message) => message.conversation_id === conversation.id)
          .map((message) => {
            const perMsg = msgAttachments.filter((item: any) => item.message_id === message.id);
            return {
              id: message.id,
              role: message.role === 'assistant' ? 'model' : 'user',
              content: message.content,
              timestamp: new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              documentIds: [...new Set(perMsg.map((item: any) => item.document_id))],
              attachmentNames: [...new Set(perMsg.map((item: any) => item.study_ai_documents?.original_filename).filter(Boolean))]
            };
          })
      };
    })
  });
});

export function createStudyAiRouter() {
  return router;
}
