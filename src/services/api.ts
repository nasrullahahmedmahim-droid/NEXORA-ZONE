import { DocumentItem, LearningRoadmap, MCQQuestion } from '../types';
import { supabase } from './supabase';
import { visibleAssistantText } from './aiStream';
import type { StudyAiContext } from './studyAiContext';
import { fetchTutorChat } from './tutorChatTransport';

export interface AiTutorRequest {
  subject: string;
  question: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  mode?: 'explanation' | 'step-by-step' | 'code-breakdown' | 'exam-oriented';
  imageBase64?: string;
  imageMimeType?: string;
  provider?: 'gemini' | 'groq' | 'openrouter';
  sourceContext?: string;
  sourceReferences?: string[];
}

export interface AiNotesRequest {
  subject: string;
  topic: string;
  format: 'revision' | 'detailed' | 'bullet' | 'definitions' | 'formula' | 'tables' | 'exam';
  sourceText?: string;
  sourceDocumentId?: string;
  academicContext?: StudyAiContext;
}

export interface AiFlashcardsRequest {
  subject: string;
  topic?: string;
  count?: number;
  sourceText?: string;
  deckName?: string;
  sourceDocumentId?: string;
  sourceReferences?: string[];
  academicContext?: StudyAiContext;
  onProgress?: (message: string) => void;
}

export interface AiMcqRequest {
  subject: string;
  topic?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  count: number;
  sourceText?: string;
  sourceDocumentId?: string;
  sourceType?: string;
  questionTypes?: string[];
  academicContext?: StudyAiContext;
}

export interface RagQueryRequest {
  query: string;
  docId?: string;
  studentId?: string;
  targetPage?: number;
  mode?: 'qa' | 'summarize-chapter' | 'compare' | 'explain-table';
  docTitle?: string;
  sourceType?: string;
  sourceText?: string;
  pages?: Array<{ pageNumber: number; citationLabel?: string; title?: string; text: string }>;
  /** Page-aware source material supplied by the reader; never inferred from an id alone. */
  selectedPageContent?: string;
  academicContext?: StudyAiContext;
  depth?: 'quick' | 'normal' | 'detailed' | 'deep' | 'exam' | 'critical';
}

export interface PersistentStudyJob {
  id: string;
  module: 'notes' | 'flashcards' | 'exam' | 'mistake_drill';
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  stage: string;
  progress: number;
  retry_count: number;
  error_detail?: string | null;
  provider?: string;
  result_data?: any;
  input_data?: Record<string, any>;
  document_ids?: string[];
  created_at: string;
  updated_at: string;
  completed_at?: string;
  idempotency_key?: string;
}

async function persistentJob<T>(module: PersistentStudyJob['module'], input: Record<string, unknown>, onProgress?: (message: string) => void): Promise<T | null> {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return null;
  const headers = { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' };
  const createdResponse = await fetch('/api/study-ai/jobs', {
    method: 'POST', headers,
    body: JSON.stringify({ module, input, idempotencyKey: crypto.randomUUID() })
  });
  const created = await createdResponse.json().catch(() => ({}));
  // The persistent queue migration is not installed on every configured
  // Supabase project yet. Keep generation available through the synchronous
  // endpoints until that schema is applied.
  if (!createdResponse.ok && isMissingStudyJobsSchema(created)) return null;
  if (!createdResponse.ok || !created.jobId) throw new Error(created.error || `Could not start persistent ${module} generation (${createdResponse.status}).`);
  let delay = 900;
  while (true) {
    const { data: { session: currentSession } } = await supabase.auth.getSession();
    if (!currentSession?.access_token) throw new Error('Your sign-in session expired while Study AI was working. Sign in again to retrieve the saved job result.');
    const response = await fetch(`/api/study-ai/jobs/${encodeURIComponent(created.jobId)}`, { headers: { Authorization: `Bearer ${currentSession.access_token}` } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.job) throw new Error(payload.error || 'Study AI job status could not be retrieved.');
    const job = payload.job as PersistentStudyJob;
    onProgress?.(job.status === 'queued' ? 'Waiting for a Study AI worker…' : `${job.stage.replace(/_/g, ' ')}${job.progress > 0 ? ` · ${job.progress}%` : ''}`);
    if (job.status === 'completed') return job.result_data as T;
    if (job.status === 'failed') throw new Error(job.error_detail || 'Study AI generation failed. Retry the failed job from its activity status.');
    if (job.status === 'cancelled') throw new Error('Study AI generation was cancelled.');
    await new Promise((resolve) => window.setTimeout(resolve, delay));
    delay = Math.min(5000, Math.round(delay * 1.35));
  }
}

export function isMissingStudyJobsSchema(payload: unknown): boolean {
  const value = payload && typeof payload === 'object' ? payload as { code?: unknown; error?: unknown; message?: unknown } : {};
  const detail = `${String(value.error || '')} ${String(value.message || '')}`;
  return value.code === 'STUDY_JOBS_SCHEMA_MISSING' || value.code === 'PGRST205' || /PGRST205|could not find the table ['"]?public\.study_ai_jobs/i.test(detail);
}

/** Transient job-table/connection failures can use the existing synchronous endpoint. */
export function canFallbackFromStudyJobFailure(payload: unknown): boolean {
  const value = payload && typeof payload === 'object' ? payload as { code?: unknown; error?: unknown; message?: unknown } : {};
  const detail = `${String(value.error || '')} ${String(value.message || '')}`;
  return isMissingStudyJobsSchema(payload) || value.code === 'PGRST003' || /timed out acquiring connection from connection pool|connection pool.*timed out|upstream.*(?:502|503|504)|gateway timeout/i.test(detail);
}

async function tryPersistentJob<T>(module: PersistentStudyJob['module'], input: Record<string, unknown>, onProgress?: (message: string) => void): Promise<T | null> {
  try { return await persistentJob<T>(module, input, onProgress); }
  catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (!canFallbackFromStudyJobFailure({ error: text })) throw error;
    onProgress?.('The job queue is temporarily unavailable; continuing with the existing direct Study AI route…');
    return null;
  }
}

export const studyJobService = {
  async list(module?: PersistentStudyJob['module']): Promise<PersistentStudyJob[]> {
    if (!supabase) return [];
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return [];
    const query = module ? `?module=${encodeURIComponent(module)}` : '';
    const response = await fetch(`/api/study-ai/jobs${query}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
    const payload = await response.json().catch(() => ({}));
    // No activity history is available until the queue migration is applied;
    // don't repeat the same schema error in every Study AI subsection.
    if (!response.ok && isMissingStudyJobsSchema(payload)) return [];
    if (!response.ok) throw new Error(payload.error || 'Study AI job history could not be retrieved.');
    return Array.isArray(payload.jobs) ? payload.jobs : [];
  },
  async retry(jobId: string): Promise<void> {
    if (!supabase) throw new Error('Sign in to retry a Study AI job.');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Sign in to retry a Study AI job.');
    const response = await fetch(`/api/study-ai/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Study AI job could not be retried.');
  },
  async cancel(jobId: string): Promise<void> {
    if (!supabase) throw new Error('Sign in to cancel a Study AI job.');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Sign in to cancel a Study AI job.');
    const response = await fetch(`/api/study-ai/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Study AI job could not be cancelled.');
  }
};

export interface OrChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
}

export interface OrDocumentRequest {
  fileName: string;
  fileBase64: string;
  fileType?: string;
  action: 'extract' | 'summary' | 'qa' | 'mcq';
  question?: string;
  count?: number;
  difficulty?: string;
  userId?: string;
}

export interface OrDocumentResponse {
  success: boolean;
  action: string;
  text?: string;
  questions?: any[] | null;
  extractedText?: string;
  usedNativeFile?: boolean;
  provider?: string;
  usage?: any;
  extractionWarnings?: string[];
}

export const apiService = {
  async fetchStudyAi(path: string, token: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(`/api/study-ai${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });
    if (response.status === 404) {
      const payload = await response.clone().json().catch(() => ({}));
      if (payload.error === 'NEXORA API route not found.') {
        throw new Error('This NEXORA server is out of date and does not have the Study AI API. Restart the NEXORA server from the current project, then reload this page.');
      }
    }
    return response;
  },

  async persistStudyDocument(document: DocumentItem, fileBase64: string, mimeType: string): Promise<{ documentId: string; status: string; pageCount?: number; pages?: DocumentItem['pages']; parsedStructure?: DocumentItem['parsedStructure'] } | null> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return null;
    const { id, name, size, type, pageCount, pages, parsedStructure } = document;
    const response = await this.fetchStudyAi('/documents', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document: { id, name, size, type, pageCount, pages, parsedStructure, mimeType }, fileBase64 }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Could not save the document to your private Study AI library.');
    if (payload.status === 'failed') throw new Error(`The file was stored, but no readable text was extracted from ${document.name}. Try a clearer scan or another format.`);
    return payload;
  },

  async fetchStudyDocumentContent(documentId: string, signal?: AbortSignal): Promise<Blob | null> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return null;
    const response = await this.fetchStudyAi(`/documents/${encodeURIComponent(documentId)}/content`, token, { method: 'GET', signal });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || 'Could not open the private document file.');
    }
    return response.blob();
  },

  async indexLegacyStudyDocument(document: DocumentItem): Promise<{ documentId: string; status: string } | null> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return null;
    const response = await this.fetchStudyAi('/documents/index-text', token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document: { id: document.id, name: document.name, size: document.size, type: document.type, pageCount: document.pageCount, pages: document.pages, extractedText: document.extractedText, parsedStructure: document.parsedStructure } })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Could not attach this library document to Study AI.');
    return payload;
  },

  async saveStudyMessage(input: { conversationId: string; messageId: string; role: 'user' | 'assistant'; content: string; attachmentIds?: string[]; title?: string }, signal?: AbortSignal): Promise<boolean> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return false;
    const response = await this.fetchStudyAi('/messages', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Could not save the Study AI message.');
    return true;
  },

  async attachStudyDocuments(conversationId: string, documentIds: string[], title?: string, signal?: AbortSignal): Promise<boolean> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return false;
    const response = await this.fetchStudyAi(`/conversations/${encodeURIComponent(conversationId)}/attachments`, token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentIds, title }), signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Could not attach documents to this conversation.');
    return true;
  },

  async retrieveStudyContext(documentIds: string[], query: string, conversationId: string, signal?: AbortSignal, readingBoundary?: { documentId: string; pageNumber: number }): Promise<Array<{ docId: string; docTitle: string; pageNumber: number; citation: string; title?: string; text: string; score: number }> | null> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return null;
    const response = await this.fetchStudyAi('/context', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documentIds, query, conversationId, readingBoundary }), signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Could not retrieve the attached documents.');
    return payload.passages || [];
  },

  async listStudyConversations(): Promise<any[] | null> {
    const { data } = await supabase?.auth.getSession() || { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return null;
    const response = await this.fetchStudyAi('/conversations?documentContent=metadata', token);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Conversation history is unavailable.');
    return payload.conversations || [];
  },

  // 1. Real AI Study Assistant (Multimodal & Multi-turn)
  async askAiTutor(params: AiTutorRequest): Promise<{ text: string; provider?: string; sourceReferences?: string[] }> {
    const res = await fetch('/api/ai/tutor', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Tutor request failed (${res.status})`);
    if (data && data.text) return data;
    throw new Error(data?.error || 'No response returned from AI');
  },

  async askCodingAssistant(params: { action: 'explain' | 'debug' | 'optimize' | 'teach' | 'tests' | 'complexity' | 'hints'; language: 'c' | 'cpp' | 'python'; source: string; question?: string; execution?: { status: string; stdout: string; stderr: string; diagnostics: string; durationMs: number; provider: string; exitCode: number | null } | null; classroomId?: string }): Promise<{ answer: string; provider?: string }> {
    let authorization: Record<string, string> = {};
    if (params.classroomId) {
      if (!supabase) throw new Error('NEXORA sign-in is unavailable because Supabase is not configured.');
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.access_token) throw new Error('Sign in again to use classroom AI.');
      authorization = { Authorization: `Bearer ${data.session.access_token}` };
    }
    const response = await fetch('/api/ai/coding-assist', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authorization }, body: JSON.stringify(params)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error || `Coding AI request failed (${response.status})`);
    if (typeof data?.answer !== 'string' || !data.answer.trim()) throw new Error('No coding explanation was returned.');
    return data;
  },
  // 2. Advanced Document Parsing Engine (Docling-Compatible)
  // Prefers the OpenRouter document pipeline (real PDF/DOCX/PPTX text
  // extraction) and falls back to the legacy Gemini endpoint.
  async parseDocument(params: {
    fileName: string;
    fileType: string;
    fileBase64: string;
    studentId?: string;
  }): Promise<DocumentItem> {
    try {
      const orStatus = await this.openRouterStatus();
      if (orStatus.configured) {
        const or = await this.openRouterDocument({
          fileName: params.fileName,
          fileBase64: params.fileBase64,
          fileType: params.fileType,
          action: 'extract',
          userId: params.studentId
        });
        const extractedText = or.extractedText || (or.action === 'extract' ? or.text : undefined);
        if (typeof extractedText === 'string' && extractedText.trim()) {
          const fileExtension = params.fileName.split('.').pop()?.toLowerCase() || params.fileType || 'file';
          const warnings = Array.isArray(or.extractionWarnings) ? [...or.extractionWarnings] : [];
          const pages: DocumentItem['pages'] = [];
          const marker = /\[(Page|Slide|Sheet|Rows)\s+(\d+)(?:\s*:\s*([^\]\n]+))?\]/gi;
          const markers = Array.from(extractedText.matchAll(marker));
          if (markers.length) {
            markers.forEach((match) => {
              const start = (match.index || 0) + match[0].length;
              const index = markers.indexOf(match);
              const end = index + 1 < markers.length ? (markers[index + 1].index || extractedText.length) : extractedText.length;
              const text=extractedText.slice(start, end).replace(/^\s*[-—]+\s*/, '').trim() || '[No selectable text was extracted for this location.]';
              pages.push({ pageNumber: Number(match[2]), citationLabel: `${match[1]} ${match[2]}`, title: match[3]?.trim() || undefined,
                text, normalizedText: text.normalize('NFKC').replace(/[\t ]+/g,' ').replace(/ *\n */g,'\n').trim() });
            });
          } else if (fileExtension === 'pptx' || fileExtension === 'ppt') {
            pages.push({ pageNumber: 1, citationLabel: 'Slide locations unavailable', title: params.fileName, text: extractedText.trim(), normalizedText: extractedText.trim().normalize('NFKC') });
            warnings.push('The extractor returned no slide markers; individual slide citations are unavailable.');
          } else if (fileExtension === 'pdf') {
            pages.push({ pageNumber: 1, citationLabel: 'Page locations unavailable', title: params.fileName, text: extractedText.trim(), normalizedText: extractedText.trim().normalize('NFKC') });
            warnings.push('The extractor returned no page markers; individual page citations are unavailable.');
          } else {
            const paragraphs = extractedText.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
            let chunk = '';
            const sections: string[] = [];
            for (const paragraph of paragraphs.length ? paragraphs : [extractedText]) {
              if (chunk && chunk.length + paragraph.length > 3600) { sections.push(chunk.trim()); chunk = ''; }
              if (paragraph.length > 3600) {
                if (chunk.trim()) sections.push(chunk.trim());
                for (let offset = 0; offset < paragraph.length; offset += 3600) sections.push(paragraph.slice(offset, offset + 3600));
                chunk = '';
              } else chunk += `${paragraph}\n\n`;
            }
            if (chunk.trim()) sections.push(chunk.trim());
            sections.forEach((text, index) => pages.push({ pageNumber: index + 1, citationLabel: `Text section ${index + 1}`, text, normalizedText: text.normalize('NFKC') }));
          }
          return {
            id: `doc_or_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, studentId: params.studentId, name: params.fileName,
            size: Math.round((params.fileBase64.length * 3) / 4), type: fileExtension, pageCount: pages.length || 1, pages,
            extractedText: extractedText.trim(), uploadedAt: new Date().toISOString(),
            parsedStructure: { headings: pages.map((p) => p.title || p.citationLabel || `Section ${p.pageNumber}`), tableCount: 0, formulaCount: 0,
              extractionStatus: warnings.length ? 'partial' : 'complete',
              extractionNote: warnings.join(' ') || `Extracted ${extractedText.length.toLocaleString()} characters across ${pages.length} structured sections.`,
              extractedCharCount: extractedText.length }
          };
        }
        if (or.success || or.usedNativeFile) throw new Error(`No readable text was extracted from ${params.fileName}. Please try a clearer scan or another file format.`);
      }
    } catch (err) {
      const status = await this.openRouterStatus().catch(() => ({ configured: false } as any));
      if (status.configured) {
        throw new Error(err instanceof Error ? err.message : 'Document extraction failed. Please try again.');
      }
    }

    const res = await fetch('/api/ai/parse-document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Document extraction failed (${res.status})`);
    if (data && data.document) {
      return data.document;
    }
    throw new Error(data?.error || 'Document parsing failed');
  },

  // 3. RAG-Powered Document Intelligence
  async queryDocumentRag(params: RagQueryRequest): Promise<{
    answer: string;
    sources: Array<{ docTitle: string; pageNumber: number; section: string; citation?: string }>;
    provider?: string;
  }> {
    const res = await fetch('/api/ai/rag', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Document analysis failed (${res.status})`);
    if (data && data.answer) return data;
    throw new Error(data?.error || 'Document analysis returned no answer');
  },

  // 4. AI Flashcards Generator (SM-2 Attributes)
  async generateFlashcards(params: AiFlashcardsRequest): Promise<any[]> {
    const cleanedSource = params.sourceText?.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim();
    if (params.sourceText && (!cleanedSource || cleanedSource.length < 80)) {
      throw new Error('The document contains too little readable text to make reliable flashcards. Review its extraction first.');
    }
    const total = Math.max(1, Math.min(500, Math.floor(params.count || 25)));
    const persistent = await tryPersistentJob<{ cards: any[] }>('flashcards', {
      subject: params.subject, topic: params.topic, count: total, sourceText: cleanedSource, deckName: params.deckName,
      sourceDocumentIds: params.sourceDocumentId ? [params.sourceDocumentId] : [], academicContext: params.academicContext
    }, params.onProgress);
    if (persistent) return persistent.cards;
    const cards: any[] = [];
    const batchSize = 20;
    for (let offset = 0; offset < total; offset += batchSize) {
      const batchCount = Math.min(batchSize, total - offset);
      params.onProgress?.(`Generating cards ${offset + 1}–${offset + batchCount} of ${total} from the complete source…`);
      const res = await fetch('/api/ai/flashcards', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: params.subject, topic: params.topic, count: batchCount,
          sourceText: cleanedSource, deckName: params.deckName,
          academicContext: params.academicContext,
          excludeFronts: cards.map((card) => card.front).slice(-100)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Flashcard generation failed (${res.status}); ${cards.length} cards were generated but not saved.`);
      if (!Array.isArray(data?.cards) || data.cards.length !== batchCount) {
        throw new Error(`Generation stopped at ${cards.length} cards because the AI returned an incomplete batch. Nothing was saved; retry with a smaller deck.`);
      }
      cards.push(...data.cards);
    }
    return cards;
  },

  // 5. AI Notes Generator
  async generateNotes(params: AiNotesRequest): Promise<string> {
    const persistent = await tryPersistentJob<{ content: string }>('notes', { ...params, sourceDocumentIds: params.sourceDocumentId ? [params.sourceDocumentId] : [] });
    if (persistent?.content) return persistent.content;
    const res = await fetch('/api/ai/notes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Note generation failed (${res.status})`);
    if (typeof data?.content === 'string' && data.content.trim()) return data.content;
    throw new Error('The AI provider returned no notes');
  },

  // 6. AI MCQ & Exam Generator
  async generateMcqs(params: AiMcqRequest): Promise<MCQQuestion[]> {
    const persistent = await tryPersistentJob<{ questions: MCQQuestion[] }>('exam', { ...params, sourceDocumentIds: params.sourceDocumentId ? [params.sourceDocumentId] : [] });
    if (persistent?.questions?.length) return persistent.questions;
    const res = await fetch('/api/ai/mcqs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Exam generation failed (${res.status})`);
    if (Array.isArray(data?.questions) && data.questions.length > 0) return data.questions as MCQQuestion[];
    throw new Error('The AI provider returned no questions');
  },

  // 7. Targeted Remediation for Mistakes
  async remediateMistakes(params: {
    weakTopics: string[];
    mistakes: any[];
    subject?: string;
  }): Promise<any[]> {
    try {
      const persistent = await persistentJob<{ remediationQuestions: any[] }>('mistake_drill', params as unknown as Record<string, unknown>);
      if (persistent) return persistent.remediationQuestions || [];
      const res = await fetch('/api/ai/remediate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json();
      if (Array.isArray(data?.remediationQuestions)) {
        return data.remediationQuestions;
      }
      throw new Error('No questions returned');
    } catch {
      return [];
    }
  },

  // 8. Personalized Learning Roadmap
  async generateRoadmap(params: {
    studentId: string;
    subject: string;
    completedTopics: string[];
    weakTopics: string[];
    studyMinutes: number;
  }): Promise<LearningRoadmap> {
    const res = await fetch('/api/ai/roadmap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    return data.roadmap;
  },

  // 9. Multiplayer Chat
  async listServerMessages(conversationId: string): Promise<any[]> {
    try {
      const res = await fetch(`/api/messages/list?conversationId=${encodeURIComponent(conversationId)}`);
      const data = await res.json();
      return data.messages || [];
    } catch {
      return [];
    }
  },

  async sendServerMessage(msg: { conversationId: string; senderId: string; senderName: string; content: string }): Promise<any> {
    const res = await fetch('/api/messages/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg)
    });
    return res.json();
  },

  // 11. OpenRouter streaming chat (server-proxied; key never reaches browser)
  async openRouterChatStream(params: {
    messages: OrChatMessage[];
    userId?: string;
    maxTokens?: number;
    temperature?: number;
    onToken?: (delta: string) => void;
    signal?: AbortSignal;
    requestId?: string;
  }): Promise<{ text: string; model?: string }> {
    const requestId = params.requestId || crypto.randomUUID();
    const res = await fetchTutorChat(JSON.stringify({
        messages: params.messages,
        userId: params.userId,
        maxTokens: params.maxTokens,
        temperature: params.temperature
      }), requestId, params.signal, params.messages.some(message =>
        Array.isArray(message.content) && message.content.some(part => part.type === 'image_url')));

    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
      throw new Error(`${err.error || 'Chat request failed'} (${res.status}, request ${requestId})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let model: string | undefined;

    let eventData: string[] = [];
    let streamFinished = false;
    const processEvent = () => {
      if (!eventData.length) return;
      const payload = eventData.join('\n');
      eventData = [];
      if (payload === '[DONE]') { streamFinished = true; return; }
      let json: any;
      try { json = JSON.parse(payload); } catch { throw new Error('The AI stream returned invalid event data.'); }
      if (json.error) throw new Error(json.error.message || json.error || 'AI stream failed');
      if (json.model) model = json.model;
      const text = visibleAssistantText(json);
      if (text) {
        fullText += text;
        params.onToken?.(text);
      }
    };

    try {
      while (!streamFinished) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (line === '') processEvent();
          else if (line.startsWith('data:')) eventData.push(line.slice(5).replace(/^ /, ''));
        }
      }
      if (buffer) {
        if (buffer.startsWith('data:')) eventData.push(buffer.slice(5).replace(/^ /, ''));
        buffer = '';
      }
      processEvent();
      if (!streamFinished) throw new Error('The answer was interrupted. Please retry.');
    } catch (error) {
      await reader.cancel(error).catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
    if (!fullText.trim()) throw new Error('The AI provider returned no answer. Please try again.');
    return { text: fullText, model };
  },

  // 12. OpenRouter document AI (extract / summary / Q&A / MCQ)
  async openRouterDocument(params: OrDocumentRequest): Promise<OrDocumentResponse> {
    const res = await fetch('/api/or/document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
    if (!res.ok) throw new Error(data.error || `Document AI failed (${res.status})`);
    return data as OrDocumentResponse;
  },

  async openRouterStatus(): Promise<{ configured: boolean; model: string }> {
    try {
      const res = await fetch('/api/or/status');
      return res.json();
    } catch {
      return { configured: false, model: '' };
    }
  },

  // 10. Multiplayer Chess & Quiz Rooms
  async createChessRoom(hostId: string, hostName: string, customCode?: string, timeControlSeconds = 0) {
    void hostId; void hostName; void customCode;
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session?.access_token) throw new Error('Sign in to create an online chess room.');
    const res = await fetch('/api/chess/rooms', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ timeControlSeconds }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Chess room could not be created.');
    return { ...payload, room: { ...payload.room, code: payload.room?.room_code } };
  },

  async joinChessRoom(code: string, guestId: string, guestName: string) {
    void guestId; void guestName;
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session?.access_token) throw new Error('Sign in to join an online chess room.');
    const res = await fetch('/api/chess/rooms/join', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Chess room could not be joined.');
    return { ...payload, room: { ...payload.room, code: payload.room?.room_code } };
  },

  async getChessRoom(code: string) {
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session?.access_token) throw new Error('Sign in to retrieve this chess room.');
    const res = await fetch(`/api/chess/rooms/${encodeURIComponent(code)}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Chess room could not be retrieved.');
    return { ...payload, room: { ...payload.room, code: payload.room?.room_code } };
  },

  async sendChessMove(code: string, from: string, to: string, promotion: string = 'q') {
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session?.access_token) throw new Error('Sign in to move in this chess room.');
    const res = await fetch(`/api/chess/rooms/${encodeURIComponent(code)}/move`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, promotion }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Chess move could not be saved.');
    return payload;
  },

  async respondToChessChallenge(gameId: string, accept: boolean) {
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session?.access_token) throw new Error('Sign in to respond to a chess challenge.');
    const res = await fetch(`/api/chess/games/${encodeURIComponent(gameId)}/respond`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ accept }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Chess challenge could not be updated.');
    return payload.game;
  },

  async sendFriendChessMove(gameId: string, from: string, to: string, promotion: string = 'q') {
    const session = (await supabase?.auth.getSession())?.data.session;
    if (!session?.access_token) throw new Error('Sign in to move in this chess game.');
    const res = await fetch(`/api/chess/games/${encodeURIComponent(gameId)}/move`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, promotion }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Chess move could not be saved.');
    return payload.game;
  },

  async createQuizRoom(hostId: string, hostName: string, category: string, questions: Array<{ id?: string; question: string; options: string[]; correctOptionIndex: number; explanation: string; subject: string; topic?: string; difficulty: string }>) {
    const res = await fetch('/api/rooms/quiz/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostId, hostName, category, questions })
    });
    return res.json();
  },

  async joinQuizRoom(code: string, guestId: string, guestName: string) {
    const res = await fetch('/api/rooms/quiz/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, guestId, guestName })
    });
    return res.json();
  },

  async getQuizRoom(code: string) {
    const res = await fetch(`/api/rooms/quiz/${encodeURIComponent(code)}`);
    return res.json();
  },

  async submitQuizScore(code: string, playerId: string, points: number, nextIndex?: number) {
    const res = await fetch(`/api/rooms/quiz/${encodeURIComponent(code)}/score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId, points, nextIndex })
    });
    return res.json();
  }
};
