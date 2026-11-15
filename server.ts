import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { Chess } from 'chess.js';
import mammoth from 'mammoth';
import { visibleAssistantText } from './src/services/aiStream';
import { extractPptxSlides, extractXlsxSheets, extractPdfPages, extractDocxSections, ExtractedDocumentPage } from './src/services/documentExtractors';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'crypto';
import { createClassroomRouter } from './src/server/classroomRoutes';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;


// High body limit for document and image uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Authenticated classroom lifecycle and LiveKit token endpoints. The router
// verifies every Supabase bearer token and authorizes membership server-side.
app.use('/api/classrooms', createClassroomRouter());

// Shared AI credentials need a server-enforced backstop. Do not key this limit
// from client-supplied user IDs, which visitors can change in the request body.
const aiRequestWindows = new Map<string, { count: number; resetAt: number }>();
function limitAiRequests(req: Request, res: Response, next: NextFunction) {
  const namespace = req.baseUrl || 'ai';
  const address = req.ip || req.socket.remoteAddress || 'unknown';
  const key = namespace + ':' + address;
  const now = Date.now();
  const limit = namespace.includes('/or') ? 60 : 30;
  const current = aiRequestWindows.get(key);
  const bucket = !current || current.resetAt <= now ? { count: 0, resetAt: now + 60_000 } : current;
  bucket.count += 1;
  aiRequestWindows.set(key, bucket);
  if (aiRequestWindows.size > 10_000) {
    for (const [oldKey, oldBucket] of aiRequestWindows) if (oldBucket.resetAt <= now) aiRequestWindows.delete(oldKey);
  }
  res.setHeader('RateLimit-Limit', String(limit));
  res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - bucket.count)));
  res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
  if (bucket.count > limit) {
    res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    return res.status(429).json({ error: 'NEXORA AI is receiving too many requests from this network. Please wait a minute and try again.' });
  }
  next();
}
app.use('/api/ai', limitAiRequests);
app.use('/api/or', limitAiRequests);

// ----------------------------------------------------
// 1. GENUINE MULTIMODAL AI SERVICE (GEMINI 3.8 FLASH & CONFIGURABLE GROQ/OPENAI)
// ----------------------------------------------------
const GEMINI_ENABLED = process.env.GEMINI_ENABLED === 'true';
const apiKey = GEMINI_ENABLED ? (process.env.GEMINI_API_KEY || '') : '';
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const ai = apiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    })
  : null;

// In-memory student document storage for fast RAG search and parsing cache
interface ServerDocumentChunk {
  docId: string;
  studentId: string;
  docTitle: string;
  pageNumber: number;
  sectionTitle: string;
  citationLabel: string;
  content: string;
  keywords: string[];
}

const documentChunksStore: ServerDocumentChunk[] = [];

// Helper: Tokenize & extract keywords for fast semantic/BM25 similarity
function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function isAssignmentQuery(query: string): boolean {
  return /\b(?:solve|answer|work\s*out|complete|do)\b.*\b(?:all|every|each|part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b|\b(?:all|every)\s+(?:part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b/i.test(query);
}

function academicContextPrompt(context: any): string {
  if (!context || typeof context !== 'object') return 'No course profile was selected.';
  const clean = (value: unknown) => typeof value === 'string' ? value.replace(/[\r\n<>]/g, ' ').trim().slice(0, 160) : '';
  return [clean(context.department) && `Department: ${clean(context.department)}`, clean(context.semester) && `Semester: ${clean(context.semester)}`, clean(context.course) && `Course: ${clean(context.course)}`].filter(Boolean).join(' | ') || 'No course profile was selected.';
}

// ----------------------------------------------------
// 3. MULTIPLAYER GAME ROOMS (CHESS & QUIZ BATTLE)
// ----------------------------------------------------
interface ChessRoom {
  code: string;
  hostId: string;
  hostName: string;
  guestId?: string;
  guestName?: string;
  fen: string;
  history: string[];
  turn: 'w' | 'b';
  status: 'waiting' | 'in_progress' | 'checkmate' | 'draw';
  lastMove?: any;
  updatedAt: number;
}

const chessRooms = new Map<string, ChessRoom>();

interface QuizRoom {
  code: string;
  category: string;
  questions: Array<{ id?: string; question: string; options: string[]; correctOptionIndex: number; explanation: string; subject: string; topic?: string; difficulty: string }>;
  hostId: string;
  hostName: string;
  guestId?: string;
  guestName?: string;
  currentQIndex: number;
  hostScore: number;
  guestScore: number;
  status: 'waiting' | 'active' | 'completed';
  updatedAt: number;
}

const quizRooms = new Map<string, QuizRoom>();

// ----------------------------------------------------
// ROUTES: HEALTH & STATUS
// ----------------------------------------------------
app.get('/api/health', (req: Request, res: Response) => {
  const configuredAiProviders = [
    process.env.OPENROUTER_API_KEY ? 'openrouter' : null,
    GEMINI_ENABLED && process.env.GEMINI_API_KEY ? 'gemini' : null,
    GROQ_API_KEY ? 'groq' : null
  ].filter(Boolean);
  res.json({
    status: 'ok',
    supabaseBrowserAuthConfigured: Boolean(
      process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
    ) && Boolean(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY),
    classroomApi: 'registered',
    livekitConfigured: Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET),
    aiConfigured: configuredAiProviders.length > 0,
    aiProviders: configuredAiProviders,
    aiModel: process.env.OPENROUTER_MODEL || (apiKey ? (process.env.GEMINI_MODEL || 'gemini-3.8-flash') : null),
    indexedDocumentChunks: documentChunksStore.length,
    serverTime: new Date().toISOString()
  });
});

// ----------------------------------------------------
// 4. REAL MULTIMODAL AI STUDY ASSISTANT (/api/ai/tutor)
// ----------------------------------------------------
app.post('/api/ai/tutor', async (req: Request, res: Response) => {
  const {
    subject = 'No academic course selected',
    question,
    history = [],
    mode = 'explanation',
    imageBase64,
    imageMimeType = 'image/png',
    provider = 'gemini',
    sourceContext = '',
    sourceReferences = []
  } = req.body;

  if (!question && !imageBase64) {
    return res.status(400).json({ error: 'Question or image is required' });
  }

  // 1. Configurable Alternative Provider (Groq / OpenAI compatible if requested)
  if (provider === 'groq' && GROQ_API_KEY) {
    try {
      const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          messages: [
            {
              role: 'system',
              content: `You are the NEXORA AI Tutor for Daffodil International University students across all departments. Adapt your explanations, examples, and terminology to the supplied subject and curriculum context. Provide structured, high-clarity academic responses with code blocks, tables, and formulas where relevant.${sourceContext ? ' When uploaded source context is present, answer only from it, state when it lacks evidence, and cite only the exact source labels provided. Never invent a page or slide.' : ''}`
            },
            ...history.map((h: any) => ({
              role: h.role === 'model' ? 'assistant' : 'user',
              content: h.text
            })),
            { role: 'user', content: `${question || 'Please analyze this.'}${sourceContext ? `\n\nUPLOADED SOURCE CONTEXT:\n${sourceContext}\n\nAllowed source labels: ${Array.isArray(sourceReferences) ? sourceReferences.join(' ; ') : ''}` : ''}` }
          ]
        })
      });
      const groqData = await groqRes.json();
      if (groqData.choices?.[0]?.message?.content) {
        return res.json({
          text: groqData.choices[0].message.content,
          provider: 'groq',
          sourceReferences: Array.isArray(sourceReferences) ? sourceReferences : []
        });
      }
    } catch (err: any) {
      console.warn('Groq provider error, falling back to Gemini:', err?.message);
    }
  }

  // 2. Primary Google Gemini API with Multimodal Vision & History Memory
  if (ai) {
    try {
      const systemInstruction = `You are the NEXORA AI Study Assistant, an academic mentor for Daffodil International University students across all departments and disciplines. Adapt your explanations, examples, terminology, and level of detail to the supplied department, semester, and subject context.

Subject Focus: ${subject}.
Mode: ${mode}.

Capabilities & Standards:
1. Explain complex academic concepts step by step with crystal clarity.
2. Solve mathematics, physics, discrete mathematics, digital logic, and algorithmic problems with full mathematical derivations and formulas.
3. If an image is attached, perform meticulous visual analysis (e.g. solve handwriting, handwritten math, state diagrams, binary trees, circuit schematics, or whiteboard code).
4. Provide practical code implementations (C, C++, Java, Python, SQL) with Big-O time and space complexity annotations.
5. Generate illustrative examples, analogies, and practice exercises.
6. Format answers cleanly using Markdown with bold headers, bullet lists, comparison tables, and LaTeX math notation ($E = mc^2$, $\\mathcal{O}(N \\log N)$).
7. Maintain conversational memory and context from prior messages.${sourceContext ? '\n\nDOCUMENT-GROUNDED MODE: Answer the current question only from the uploaded-source context in the latest user message. Ignore prior assistant claims if unsupported by those passages. If the passages do not support a complete answer, say what is missing instead of guessing. Cite only the exact allowed source labels supplied; do not invent page, slide, or section numbers.' : ''}`;

      // Build structured contents array with history
      const contents: any[] = [];

      // Add previous turns
      if (Array.isArray(history) && history.length > 0) {
        history.slice(-10).forEach((turn: any) => {
          if (turn.text && turn.text.trim()) {
            contents.push({
              role: turn.role === 'model' ? 'model' : 'user',
              parts: [{ text: turn.text }]
            });
          }
        });
      }

      // Add current turn with multimodal vision support
      const currentParts: any[] = [];
      if (imageBase64) {
        const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
        currentParts.push({
          inlineData: {
            mimeType: imageMimeType,
            data: cleanBase64
          }
        });
      }

      const promptText = `${question || 'Please inspect the attached image, solve the academic problem, and provide a step-by-step breakdown.'}${sourceContext ? `\n\nUPLOADED SOURCE CONTEXT:\n${sourceContext}\n\nAllowed source labels (cite only these exact labels): ${Array.isArray(sourceReferences) ? sourceReferences.join(' ; ') : ''}` : ''}`;
      currentParts.push({ text: promptText });

      contents.push({
        role: 'user',
        parts: currentParts
      });

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents,
        config: {
          systemInstruction
        }
      });

      if (response && response.text) {
        return res.json({
          text: response.text,
          provider: 'gemini-3.8-flash',
          sourceReferences: Array.isArray(sourceReferences) ? sourceReferences : []
        });
      }
    } catch (err: any) {
      console.error('Gemini Study Assistant inference error:', err?.message);
    }
  }

  return res.status(503).json({ error: 'No AI provider returned a response. Check the configured provider and try again.' });
});

// ----------------------------------------------------
// 5. ADVANCED DOCUMENT PARSING ENGINE (/api/ai/parse-document)
// Supports PDF, PPTX, DOCX, JPG, PNG, WEBP with Docling-compatible structure
// ----------------------------------------------------
app.post('/api/ai/parse-document', async (req: Request, res: Response) => {
  const {
    fileName,
    fileType,
    fileBase64,
    studentId = 'usr_25315774'
  } = req.body;

  if (!fileBase64 || !fileName) {
    return res.status(400).json({ error: 'Missing fileBase64 or fileName' });
  }

  const docId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
  const ext = (fileName.split('.').pop() || '').toLowerCase();

  try {
    const buffer = Buffer.from(cleanBase64, 'base64');
    let pages: any[] = [];
    let fullExtractedText = '';
    let extractionNote = '';
    const marked = (items: any[], kind: string) => items.map((page) => `[${kind} ${page.pageNumber}${page.title ? `: ${page.title}` : ''}]\n${page.text}`).join('\n\n');
    if (['txt','md','markdown','csv'].includes(ext)) {
      fullExtractedText = buffer.toString('utf8').replace(/^\uFEFF/, '');
      pages = fullExtractedText.split(/\n\s*\n/).filter((part) => part.trim()).map((text, index) => ({ pageNumber: index + 1, citationLabel: `Text section ${index + 1}`, text }));
    } else if (ext === 'docx') {
      pages = await extractDocxSections(buffer);
      fullExtractedText = marked(pages, 'Section');
      if (pages.some((page) => page.hasImages)) extractionNote = 'Word headings, paragraphs, lists and tables were extracted; embedded images were detected but not visually analyzed by this text pipeline.';
    } else if (ext === 'pptx') {
      const slides = await extractPptxSlides(buffer);
      pages = slides.map(({ images, ...page }) => page);
      fullExtractedText = marked(pages, 'Slide');
      if (slides.some((slide) => slide.images.length)) extractionNote = 'Slide text, tables and notes were extracted. Embedded images were detected but are not visually analyzed because the OpenRouter vision path is unavailable.';
    } else if (ext === 'xlsx') {
      pages = await extractXlsxSheets(buffer);
      fullExtractedText = marked(pages, 'Sheet');
    } else if (ext === 'pdf') {
      pages = await extractPdfPages(buffer);
      if (pages.some((page) => !page.text.includes('No selectable text found'))) fullExtractedText = marked(pages, 'Page');
      else if (ai) {
        const response = await ai.models.generateContent({ model: process.env.GEMINI_MODEL || 'gemini-3.8-flash', contents: { parts: [
          { inlineData: { mimeType: 'application/pdf', data: cleanBase64 } },
          { text: `Extract readable text from every page of ${fileName}. Preserve page order and use [Page N] markers. Mark unreadable content as [unclear], do not guess.` }
        ] } });
        fullExtractedText = response.text || '';
        extractionNote = 'Scanned PDF text was extracted by AI; review OCR carefully.';
      } else extractionNote = 'This PDF contains no selectable text. Configure Gemini for scan OCR or upload a text-based PDF.';
    } else if (['jpg','jpeg','png','webp'].includes(ext) && ai) {
      const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const response = await ai.models.generateContent({ model: process.env.GEMINI_MODEL || 'gemini-3.8-flash', contents: { parts: [
        { inlineData: { mimeType, data: cleanBase64 } }, { text: 'Transcribe visible text faithfully. Describe visible educational diagrams only from evidence and mark uncertainty.' }
      ] } });
      fullExtractedText = response.text || '';
      pages = [{ pageNumber: 1, citationLabel: 'Image 1', text: fullExtractedText }];
      extractionNote = 'Image text and visual descriptions were generated by AI; verify uncertain details.';
    } else if (['jpg','jpeg','png','webp'].includes(ext)) {
      return res.status(503).json({ error: 'Image extraction requires a configured AI vision provider.' });
    } else {
      return res.status(415).json({ error: `Unsupported or encrypted file type: .${ext}` });
    }
    if (!pages.length && fullExtractedText.trim()) pages = [{ pageNumber: 1, citationLabel: 'Text section 1', text: fullExtractedText }];
    if (!fullExtractedText.trim() && !pages.length) return res.status(422).json({ error: `No readable content could be extracted from ${fileName}.` });

    const sourceKind = ext === 'pptx' || ext === 'ppt' ? 'Slide'
      : ext === 'docx' || ext === 'doc' || ext === 'txt' || ext === 'md' ? 'Section'
        : ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? 'Image' : 'Page';
    pages = pages.map((page) => ({ ...page, citationLabel: page.citationLabel || `${sourceKind} ${page.pageNumber}` }));

    // Index all pages into server RAG vector store with honest source locations.
    pages.forEach((p) => {
      documentChunksStore.push({
        docId,
        studentId,
        docTitle: fileName,
        pageNumber: p.pageNumber,
        sectionTitle: p.title || `Page ${p.pageNumber}`,
        citationLabel: p.citationLabel || `${sourceKind} ${p.pageNumber}`,
        content: p.text,
        keywords: extractKeywords(p.text + ' ' + (p.title || ''))
      });
    });

    const parsedDocument = {
      id: docId,
      studentId,
      name: fileName,
      size: Math.round((cleanBase64.length * 3) / 4),
      type: ext,
      pageCount: pages.length || 1,
      pages,
      extractedText: fullExtractedText,
      uploadedAt: new Date().toISOString(),
      parsedStructure: {
        headings: pages.map((p) => p.title || `Page ${p.pageNumber}`),
        slideCount: ext === 'pptx' ? pages.length : undefined,
        tableCount: pages.reduce((acc, p) => acc + (p.tables?.length || 0), 0),
        formulaCount: pages.reduce((acc, p) => acc + (p.formulas?.length || 0), 0),
        extractionStatus: fullExtractedText.trim() ? (extractionNote ? 'partial' : 'complete') : 'failed',
        extractionNote: extractionNote || (fullExtractedText.trim() ? `Extracted ${fullExtractedText.length.toLocaleString()} characters across ${pages.length} page/slide sections. Review scans and complex layouts.` : 'No readable text was extracted.'),
        extractedCharCount: fullExtractedText.length
      }
    };

    res.json({
      success: true,
      document: parsedDocument
    });
  } catch (err: any) {
    console.error('Document parsing error:', err);
    res.status(500).json({ error: 'Failed to parse document', details: err?.message });
  }
});

// ----------------------------------------------------
// 6. RAG-POWERED DOCUMENT INTELLIGENCE (/api/ai/rag)
// Answers questions with exact page references without repeated re-processing
// ----------------------------------------------------
function ragDepthInstruction(depth: unknown): string {
  const instructions: Record<string, string> = {
    quick: 'Be concise and answer directly; include only essential explanation and citations.',
    normal: 'Give a clear, balanced explanation and define technical terms needed to understand it.',
    detailed: 'Explain each important point, define terminology, and include a clearly labeled illustrative example where useful.',
    deep: 'Teach the supplied evidence carefully at university level. Explain important points, terminology, why they matter, source-supported relationships, formulas or visual evidence, and useful takeaways. Label illustrative examples and do not add unsupported claims.',
    exam: 'Use an exam-oriented structure with key definitions, distinctions, formulas and source citations. Do not claim exam relevance unless supported by supplied context.',
    critical: 'Analyze the supplied material rigorously: identify claims, evidence, assumptions, relationships and limitations. Separate source statements from interpretation and cite evidence.'
  };
  return instructions[String(depth)] || instructions.normal;
}

app.post('/api/ai/rag', async (req: Request, res: Response) => {
  const {
    query,
    docId,
    studentId = 'usr_25315774',
    targetPage,
    docTitle = 'Uploaded study document',
    pages = [],
    sourceText = '',
    sourceType = '',
    academicContext,
    depth = 'normal',
    mode = 'qa' // 'qa' | 'summarize-chapter' | 'compare' | 'explain-table'
  } = req.body;

  if (!query && !targetPage) {
    return res.status(400).json({ error: 'Query or targetPage is required' });
  }

  // Retrieve only from the document pages included with the current request.
  // The old process-memory index was non-persistent and trusted a client-claimed
  // owner ID, which could leak stale passages after account changes.
  let candidateChunks: ServerDocumentChunk[] = [];
  if (Array.isArray(pages) && pages.length) {
    candidateChunks = pages.filter((page: any) => typeof page?.text === 'string' && page.text.trim()).map((page: any) => ({
      docId: docId || 'request-document', studentId, docTitle,
      pageNumber: Number(page.pageNumber) || 1,
      sectionTitle: String(page.title || page.citationLabel || `Section ${page.pageNumber || 1}`),
      citationLabel: String(page.citationLabel || `Section ${Number(page.pageNumber) || 1}`),
      content: String(page.text), keywords: extractKeywords(`${page.title || ''} ${page.text}`)
    }));
  } else if (typeof sourceText === 'string' && sourceText.trim()) {
    const chunks = sourceText.split(/\n\s*\n/).filter((part: string) => part.trim());
    candidateChunks = chunks.map((content: string, index: number) => ({
      docId: docId || 'request-document', studentId, docTitle,
      pageNumber: index + 1, sectionTitle: `Text section ${index + 1}`, citationLabel: `Text section ${index + 1}`, content,
      keywords: extractKeywords(content)
    }));
  }

  // If targetPage specified, prioritize that page
  if (targetPage) {
    const pageNum = parseInt(String(targetPage), 10);
    const pageChunks = candidateChunks.filter((c) => c.pageNumber === pageNum);
    if (pageChunks.length > 0) {
      candidateChunks = pageChunks;
    } else {
      return res.json({
        answer: `Page or slide ${pageNum} is not available in the extracted source text, so I can’t verify or explain it.`,
        sources: [],
        provider: 'grounded-no-match',
        grounded: false
      });
    }
  }

  const questionMatch = String(query || '').match(/\b(?:question|problem|q)\s*#?\s*(\d+)\b/i);
  if (!targetPage && questionMatch) {
    const number = questionMatch[1];
    const matches = candidateChunks.filter((chunk) => new RegExp(`(?:^|\\n)\\s*${number}\\s*[.)]\\s+`, 'm').test(chunk.content));
    if (!matches.length) return res.json({ answer: `Question ${number} was not found in the extracted pages of this document.`, sources: [], provider: 'grounded-no-match', grounded: false });
    const context = matches.slice(0, 10);
    const depthGuide = ragDepthInstruction(depth);
    const groundedPrompt = `Student query: ${query}\nCourse context: ${academicContextPrompt(academicContext)}\nRequested depth: ${depthGuide}\n\nAnswer using only the numbered problem(s) below from the uploaded file. Use course context to choose suitable terminology and depth, but not as source evidence. If the same number occurs in multiple sections, identify each section/page so the student can disambiguate. Do not invent or silently repair equation symbols. Cite exact source labels.\n\n${context.map((chunk) => `[Source: ${docTitle} | ${chunk.citationLabel}]\n${chunk.content}`).join('\n\n---\n\n')}`;
    try {
      const answer = await generateOpenRouterText(groundedPrompt);
      return res.json({ answer, sources: context.map((c) => ({ docTitle, pageNumber: c.pageNumber, section: c.sectionTitle, citation: `[Source: ${docTitle} | ${c.citationLabel}]` })), provider: OR_MODEL });
    } catch (err: any) { return res.status(502).json({ error: err?.message || 'Document question analysis failed.' }); }
  }

  // Rank candidate chunks by keyword overlap and query relevance
  const queryTokens = extractKeywords(query || `Page ${targetPage}`);
  const scoredChunks = candidateChunks.map((chunk) => {
    let score = 0;
    queryTokens.forEach((token) => {
      if (chunk.keywords.includes(token)) score += 2;
      if (chunk.sectionTitle.toLowerCase().includes(token)) score += 4;
    });
    if (targetPage && chunk.pageNumber === parseInt(String(targetPage), 10)) {
      score += 10;
    }
    return { chunk, score };
  });

  scoredChunks.sort((a, b) => b.score - a.score);
  let topChunks = scoredChunks.filter((s) => s.score > 0).slice(0, 6).map((s) => s.chunk);
  const broadRequest = /\b(sum\s*up|summari[sz](?:e|ing|ation)?|overview|what(?:'s| is) (?:inside|in) (?:the )?(?:slides?|presentation|document|file)|what(?:'s| is) this|explain (?:this|it|these)|help me understand|whole (?:chapter|document|file|presentation)|all slides|key points|generate .{0,30}(?:mcq|question|exam).{0,25}(?:this|document|slide|material))\b/i.test(query || '') || isAssignmentQuery(String(query || ''));
  if (broadRequest) {
    topChunks = candidateChunks.slice(0, Math.min(candidateChunks.length, 20));
  } else if (!topChunks.length && !queryTokens.length) {
    topChunks = candidateChunks.slice(0, 6);
  }

  if (!topChunks.length) {
    return res.json({
      answer: 'I could not find relevant evidence for this question in the uploaded document. Please try a more specific query or check the extracted text for the page or slide you mean.',
      sources: [],
      provider: 'grounded-no-match',
      grounded: false
    });
  }

  const contextText = topChunks
    .map(
      (c) =>
        `[Source: ${c.docTitle} | ${c.citationLabel}]\n${c.content}`
    )
    .join('\n\n---\n\n');
  const courseContext = academicContextPrompt(academicContext);
  const depthGuide = ragDepthInstruction(depth);

  // 2. Grounded generation using the configured free OpenRouter model
  if (OR_KEY) {
    try {
      const prompt = `Student query: ${query || `Explain page ${targetPage}`}\nCourse context: ${courseContext}\nRequested depth: ${depthGuide}\n\nRetrieved context from the uploaded document:\n${contextText}\n\nAnswer only from this context. Use course context to choose suitable terminology and depth, but do not treat it as source evidence. Cite only the exact [Source: ...] labels above, and clearly say when the source does not contain enough information. Never invent a page, slide, section, or citation.`;
      const answer = await generateOpenRouterText(prompt);
      return res.json({
        answer,
        sources: topChunks.map((c) => ({ docTitle: c.docTitle, pageNumber: c.pageNumber, section: c.sectionTitle, citation: `[Source: ${c.docTitle} | ${c.citationLabel}]` })),
        provider: OR_MODEL
      });
    } catch (err: any) {
      console.error('OpenRouter document analysis failed:', err?.message);
      return res.status(502).json({ error: err?.message || 'Document analysis failed' });
    }
  }

  // 3. Gemini generation for installations that have not configured OpenRouter.
  if (ai) {
    try {
      const prompt = `Student Query: "${query || `Explain page ${targetPage}`}"

Requested explanation depth: ${ragDepthInstruction(depth)}

Retrieved Context from Student Documents:
${contextText || 'No specific document chunks indexed yet.'}

Instructions:
1. Answer the student's question accurately using ONLY the retrieved document context.
2. Cite only exact [Source: ...] labels present in the retrieved context. Never invent a location or citation.
3. If explaining a table, diagram, or formula, provide a clear breakdown.
4. If the retrieved material does not contain the answer, state honestly that the specific page or section does not discuss that topic, and do NOT fabricate citations.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          systemInstruction:
            'You are NEXORA Document Intelligence RAG engine. Provide grounded, citation-rich answers referencing source pages.'
        }
      });

      if (response && response.text) {
        return res.json({
          answer: response.text,
          sources: topChunks.map((c) => ({
            docTitle: c.docTitle,
            pageNumber: c.pageNumber,
            section: c.sectionTitle,
            citation: `[Source: ${c.docTitle} | ${c.citationLabel}]`
          })),
          provider: 'gemini-3.8-flash'
        });
      }
    } catch (err: any) {
      console.warn('RAG Gemini error, using grounded fallback:', err?.message);
    }
  }

  return res.status(503).json({ error: 'No AI provider is configured. Configure OpenRouter or Gemini on the server.' });
});

// ----------------------------------------------------
// 7. AI FLASHCARD GENERATOR WITH SM-2 ATTRIBUTES (/api/ai/flashcards)
// Generates Q&A cards from PDFs, PPTX, notes, or topics
// ----------------------------------------------------
app.post('/api/ai/flashcards', async (req: Request, res: Response) => {
  const { subject = 'Computer Science', topic, count = 10, sourceText, deckName, excludeFronts = [], academicContext } = req.body;

  if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 20) {
    return res.status(400).json({ error: 'Each flashcard generation batch must contain between 1 and 20 cards.' });
  }
  const normalizedSource = typeof sourceText === 'string'
    ? sourceText.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim()
    : '';
  if (sourceText && normalizedSource.length < 80) {
    return res.status(422).json({ error: 'The uploaded document has too little readable text for reliable flashcards. Review extraction or upload a clearer copy.' });
  }
  const excluded = new Set(Array.isArray(excludeFronts) ? excludeFronts.map((v: any) => String(v).toLowerCase().trim()) : []);

  if (OR_KEY) {
    try {
      const requested = Number(count);
      const source = normalizedSource || topic || subject;
      const parts = Math.min(requested, Math.max(1, Math.ceil(source.length / 12000)));
      const targetPerPart = Math.floor(requested / parts);
      const remainder = requested % parts;
      const boundaries = Array.from({ length: parts + 1 }, (_, index) => {
        const nominal = Math.floor(index * source.length / parts);
        if (index === 0 || index === parts) return nominal;
        const nextLine = source.indexOf('\n', nominal);
        if (nextLine >= nominal && nextLine - nominal <= 800) return nextLine + 1;
        const previousLine = source.lastIndexOf('\n', nominal);
        return previousLine >= 0 && nominal - previousLine <= 800 ? previousLine + 1 : nominal;
      });
      const jobs: Array<{ source: string; part: number; total: number; count: number }> = [];
      for (let part = 0; part < parts; part++) {
        const start = boundaries[part];
        const end = Math.max(start, boundaries[part + 1]);
        let remaining = targetPerPart + (part < remainder ? 1 : 0);
        while (remaining > 0) {
          const batch = Math.min(10, remaining);
          jobs.push({ source: source.slice(start, end), part, total: parts, count: batch });
          remaining -= batch;
        }
      }
      const cardsOut: any[] = [];
      for (const job of jobs) {
        const allowedSourceReferences = Array.from(new Set(job.source.match(/\[Source:[^\]\r\n]+\]/g) || []));
        const prompt = `Create exactly ${job.count} concise, high-quality flashcards for ${subject}${topic ? ` focused on ${topic}` : ''}. Academic context: ${academicContextPrompt(academicContext)}. This material is section ${job.part + 1} of ${job.total} equal-length sections spanning the COMPLETE uploaded document. Cover examinable concepts, definitions, mechanisms, formulas and examples. Ask one clear question per card, keep each answer self-contained, preserve mathematical notation, and do not add unsupported facts. For each card, include sourceReferences as an array copied exactly from the source labels that support it. Use only these allowed labels: ${allowedSourceReferences.join(' ; ') || 'No page labels were supplied; return an empty array.'} Do not invent locations. Do not repeat these already generated questions: ${[...excluded, ...cardsOut.map((c) => c.front.toLowerCase().trim())].slice(-120).join(' | ') || 'none'}. Return exactly ${job.count} items as a JSON array of objects with front, back, difficulty (easy|medium|hard), topic, and sourceReferences.\n\nCOMPLETE-SOURCE SECTION ${job.part + 1}/${job.total}:\n${job.source}`;
        const generated = await generateOpenRouterText(prompt);
        const parsed = parseOpenRouterJsonArray(generated, ['cards', 'flashcards', 'items']);
        if (!Array.isArray(parsed)) throw new Error(`No cards were returned for source section ${job.part + 1}`);
        const valid = parsed.map((card: any) => ({
          front: String(card.front || '').trim(), back: String(card.back || '').trim(),
          difficulty: ['easy', 'medium', 'hard'].includes(String(card.difficulty).toLowerCase()) ? String(card.difficulty).toLowerCase() : 'medium',
          topic: String(card.topic || topic || 'General').trim(),
          sourceReferences: Array.isArray(card.sourceReferences) ? card.sourceReferences.map(String).filter((reference: string) => allowedSourceReferences.includes(reference)) : []
        })).filter((card: any) => card.front && card.back && !excluded.has(card.front.toLowerCase().trim()));
        if (allowedSourceReferences.length && valid.some((card: any) => card.sourceReferences.length === 0)) {
          throw new Error(`The AI returned an uncited flashcard for source section ${job.part + 1}. Nothing was saved; retry or request fewer cards.`);
        }
        if (valid.length !== job.count) throw new Error(`The AI returned ${valid.length} unique cards for a ${job.count}-card section batch.`);
        cardsOut.push(...valid);
      }
      const selected = cardsOut;
      const uniqueFronts = new Set(selected.map((card) => card.front.toLowerCase().replace(/\W+/g, ' ').trim()));
      if (uniqueFronts.size !== selected.length) throw new Error('The AI repeated questions in this deck. Nothing was saved; try again or request fewer cards.');
      const cards = selected.map((c: any, i: number) => ({
        id: `fc_${Date.now()}_${i}`, front: c.front, back: c.back, subject,
        topic: c.topic, difficulty: c.difficulty, status: 'new',
        repetitions: 0, intervalDays: 1, easinessFactor: 2.5, deckName: deckName || topic || 'Study Deck', sourceReferences: c.sourceReferences
      }));
      return res.json({ cards, provider: OR_MODEL, sourceCovered: normalizedSource.length, sectionCount: parts });
    } catch (err: any) {
      console.error('OpenRouter flashcard generation failed:', err?.message);
      return res.status(502).json({ error: err?.message || 'Flashcard generation failed' });
    }
  }

  if (ai) {
    try {
      if (normalizedSource) {
        return res.status(503).json({ error: 'The configured model cannot reliably process this source in full right now. Please use a configured document-capable provider; no partial deck was saved.' });
      }
      const prompt = `Generate ${count} high-yield study flashcards for subject "${subject}" on topic "${topic || 'Core Curriculum'}".
Academic context: ${academicContextPrompt(academicContext)}. Use this only to tailor terminology and depth.
${sourceText ? `Based strictly on this source text:\n${sourceText.slice(0, 10000)}` : ''}

Format as a JSON array of objects:
[
  {
    "front": "Clear, testing question or prompt",
    "back": "Concise, authoritative answer with key formula or definition",
    "difficulty": "easy" | "medium" | "hard",
    "topic": "Subtopic title"
  }
]`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json'
        }
      });

      const parsed = JSON.parse(response.text || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        const enriched = parsed.map((c, i) => ({
          id: `fc_${Date.now()}_${i}`,
          front: c.front,
          back: c.back,
          subject,
          topic: c.topic || topic || 'General',
          difficulty: c.difficulty || 'medium',
          status: 'new',
          repetitions: 0,
          intervalDays: 1,
          easinessFactor: 2.5,
          deckName: deckName || topic || 'General Deck'
        }));
        return res.json({ cards: enriched, provider: 'gemini-3.8-flash' });
      }
    } catch (err: any) {
      console.warn('Flashcards Gemini fallback:', err?.message);
    }
  }

  return res.status(503).json({ error: 'No AI provider is configured. Configure the OpenRouter key or Gemini key on the server.' });
});

// ----------------------------------------------------
// 8. AI NOTES GENERATOR (/api/ai/notes)
// Short revision, chapter notes, bullet summaries, formula sheets, comparison tables
// ----------------------------------------------------
app.post('/api/ai/notes', async (req: Request, res: Response) => {
  const {
    subject = 'Computer Science',
    topic,
    format = 'detailed', // 'revision' | 'detailed' | 'bullet' | 'definitions' | 'formula' | 'tables' | 'exam'
    sourceText
  } = req.body;

  if (!topic && !sourceText) {
    return res.status(400).json({ error: 'Topic or sourceText is required' });
  }

  if (OR_KEY) {
    try {
      const formatInstructions: Record<string, string> = {
        detailed: 'Write a teaching chapter: learning objectives, prerequisites, concepts in logical order, step-by-step explanations and derivations, worked examples, misconceptions, and a recap. Define symbols before using them.',
        revision: 'Write a short last-day revision sheet: only high-yield ideas, compact definitions, essential formulas, memory cues, and a final rapid-review checklist. Keep it concise.',
        bullet: 'Write scannable hierarchical bullet notes only. Group related facts under short headings; use nested bullets for details and do not write long paragraphs.',
        definitions: 'Create a glossary. Use a Markdown table with Term, Precise definition, Explanation/example, and Related terms. Include every important term in this source; do not add unsupported definitions.',
        formula: 'Create a formula sheet. For each formula include the formula in display math, what each symbol means, assumptions/conditions, units when applicable, and one short source-grounded use/example. Group formulas by topic and preserve signs, bounds, and exponents carefully.',
        tables: 'Create comparison tables as the main output. Identify comparable concepts in the source and use a Markdown table with clear criteria as columns. Explain the most important trade-offs after each table. Do not invent a comparison dimension unsupported by the material.',
        exam: 'Create exam-focused study notes: likely question styles supported by this material, model answer outlines, must-remember definitions/formulas, common errors, and a final checklist. Do not claim a question is historically common unless the source says so.'
      };
      const instruction = formatInstructions[format] || formatInstructions.detailed;
      const source = String(sourceText || topic || subject).trim();
      const sourceParts = source.match(/[\s\S]{1,12000}/g) || [];
      const generatedParts: string[] = [];
      for (let index = 0; index < sourceParts.length; index++) {
        const sectionLabel = sourceParts.length > 1 ? `Source section ${index + 1} of ${sourceParts.length}` : 'Complete source';
        const basePrompt = `You are @NEXORA AI creating the requested study-note format. Follow the format requirements literally; do not substitute generic prose. Use only the source, preserve formulas accurately in LaTeX, and state if the source is unclear.\n\nACADEMIC CONTEXT: ${academicContextPrompt(req.body.academicContext)}\nSUBJECT: ${subject}\nTOPIC: ${topic || 'derive from source'}\nSELECTED FORMAT: ${format}\nFORMAT REQUIREMENTS: ${instruction}\n\nCover ${sectionLabel}. Keep its own headings and examples, and avoid repeating content from earlier section output.\n\nSOURCE ${sectionLabel.toUpperCase()}:\n${sourceParts[index]}`;
        let generated = await generateOpenRouterText(basePrompt);
        const hasTable = /\|[^\n]+\|\s*\n\s*\|?\s*:?-{2,}/.test(generated);
        const sourceHasMath = /[=∑∫√π≤≥]\\?frac|\\(?:frac|sqrt|sum|int)|[=∑∫√π≤≥]/.test(sourceParts[index]);
        const formatMissed = (format === 'tables' || format === 'definitions') && !hasTable
          || format === 'formula' && sourceHasMath && !(/[=∑∫√π≤≥]|\\(?:frac|sqrt|sum|int)/.test(generated));
        if (formatMissed) {
          generated = await generateOpenRouterText(`${basePrompt}\n\nFORMAT VALIDATION FAILED: The previous draft did not include the required ${format === 'formula' ? 'formula notation' : 'Markdown table'}. Rewrite this section and satisfy the selected format explicitly. If a formula/table cannot be extracted from this section, state that clearly instead of inventing one.`);
        }
        if (!generated.trim()) throw new Error(`No notes were returned for ${sectionLabel.toLowerCase()}`);
        generatedParts.push(generated);
      }
      const content = generatedParts.join(sourceParts.length > 1 ? '\n\n---\n\n' : '');
      return res.json({ content, provider: OR_MODEL, sourceCharacters: source.length, sourceSections: sourceParts.length, format });
    } catch (err: any) {
      console.error('OpenRouter note generation failed:', err?.message);
      return res.status(502).json({ error: err?.message || 'Note generation failed' });
    }
  }

  if (ai) {
    try {
      const formatInstructions: Record<string, string> = {
        revision: 'Produce concise last-day revision notes: high-yield points, key definitions, formulas and a rapid-review checklist.',
        detailed: 'Produce comprehensive chapter notes with theoretical foundations, architecture, and step-by-step algorithms.',
        bullet: 'Produce hierarchical bullet-only notes with headings and nested points; avoid long paragraphs.',
        definitions: 'Produce a glossary Markdown table with Term, Precise definition, Example, and Related terms columns.',
        formula: 'Produce a formula sheet. For every formula show LaTeX, define symbols, state conditions/units, and give a source-based example.',
        tables: 'Make Markdown comparison tables the main output. Include explicit criteria columns and explain trade-offs beneath each table.',
        exam: 'Produce exam-focused notes with likely exam questions, model answers, and common student pitfalls.'
      };

      const prompt = `You are a distinguished university professor at Daffodil International University.
Academic context: ${academicContextPrompt(req.body.academicContext)}. Use this only to tailor terminology and depth, not as evidence.
Create study lecture notes for:
Subject: ${subject}
Topic: ${topic || 'Course Notes'}
Format: ${format} (${formatInstructions[format] || formatInstructions.detailed})

${sourceText ? `Use the student's uploaded source text:\n${sourceText}` : ''}

Include bold headings, markdown tables, LaTeX formulas, code snippets, and key takeaways.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt
      });

      if (response && response.text) {
        return res.json({ content: response.text, provider: 'gemini-3.8-flash' });
      }
    } catch (err: any) {
      console.warn('Notes Gemini generation failed:', err?.message);
    }
  }

  return res.status(503).json({ error: 'No AI provider is configured. Configure the OpenRouter key or Gemini key on the server.' });
});

// ----------------------------------------------------
// 9. AI MCQ & INTERACTIVE EXAM GENERATOR (/api/ai/mcqs)
// Generates full exams from uploaded materials with countdown timer & scoring
// ----------------------------------------------------
app.post('/api/ai/mcqs', async (req: Request, res: Response) => {
  const {
    subject = 'Computer Science',
    topic,
    difficulty = 'medium',
    count = 10,
    sourceText,
    questionTypes = ['single', 'multiple', 'true-false', 'short']
  } = req.body;

  if (OR_KEY) {
    try {
      const allowedSourceReferences = Array.from(new Set(String(sourceText || '').match(/\[Source:[^\]\r\n]+\]/g) || []));
      const prompt = `Create exactly ${count} ${difficulty} university exam questions for ${subject}, on ${topic || 'the supplied course material'}. Academic context: ${academicContextPrompt(req.body.academicContext)}. Select high-value examinable material: central definitions, key principles, formulas, important examples, distinctions, and concepts emphasized by headings or repeated explanations. Cover the supplied section faithfully. Every answer and explanation must be supported by the source; do not invent facts or fill gaps from general knowledge. For every question, include sourceReferences copied exactly from the allowed labels that support the correct answer and rationale. Allowed labels: ${allowedSourceReferences.join(' ; ') || 'No page labels supplied; use an empty array.'} Never invent a page, slide, or section. Return a JSON object with a "questions" array. Each item must have question, options (exactly four strings), correctOptionIndex (0-3), explanation, subject, topic, difficulty, type "single", and sourceReferences. Ensure every string is properly escaped and the JSON is syntactically valid.\n\nSOURCE MATERIAL:\n${sourceText ? sourceText.slice(0, 60000) : topic || subject}`;
      const generated = await generateOpenRouterText(prompt, true);
      let parsed: any[];
      try {
        parsed = parseOpenRouterJsonArray(generated, ['questions', 'mcqs', 'items']);
      } catch {
        // Models occasionally emit a truncated or malformed batch. Give one
        // repair attempt, preserving the generated content and never inventing
        // additional questions or facts.
        const repaired = await generateOpenRouterText(`Repair the malformed JSON below. Return only a valid JSON object with a "questions" array. Preserve all question content and values exactly; only repair JSON syntax and escaping. Do not add or remove questions.\n\n${generated}`, true);
        parsed = parseOpenRouterJsonArray(repaired, ['questions', 'mcqs', 'items']);
      }
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('The model returned no questions');
      const questions = parsed.filter((q: any) => q.question && Array.isArray(q.options) && q.options.length === 4 && Number.isInteger(q.correctOptionIndex) && q.correctOptionIndex >= 0 && q.correctOptionIndex < 4).map((q: any) => ({
        ...q,
        sourceReferences: Array.isArray(q.sourceReferences) ? q.sourceReferences.map(String).filter((reference: string) => allowedSourceReferences.includes(reference)) : []
      }));
      if (!questions.length) throw new Error('The model returned invalid exam questions');
      if (allowedSourceReferences.length && questions.some((q: any) => !q.sourceReferences.length)) throw new Error('The AI returned an exam question without a verifiable page or slide citation. Retry generation or use a clearer source.');
      return res.json({ questions, provider: OR_MODEL });
    } catch (err: any) {
      console.error('OpenRouter exam generation failed:', err?.message);
      return res.status(502).json({ error: err?.message || 'Exam generation failed' });
    }
  }

  if (ai) {
    try {
      const allowedSourceReferences = Array.from(new Set(String(sourceText || '').match(/\[Source:[^\]\r\n]+\]/g) || []));
      const prompt = `Create an interactive university examination containing ${count} questions for subject "${subject}" on "${topic || 'the supplied course material'}".
Academic context: ${academicContextPrompt(req.body.academicContext)}. Use this only to tailor terminology and depth, not as evidence.
Difficulty level: ${difficulty}.
${sourceText ? `Based strictly on this course material. Prioritize central definitions, principles, formulas, significant examples, distinctions, and concepts emphasized by headings or repeated explanations. Do not invent facts beyond the source. Each question must have sourceReferences copied exactly from the allowed labels below that support its answer and explanation. Never invent a location. Allowed labels: ${allowedSourceReferences.join(' ; ') || 'No page labels supplied; return an empty array.'}\n${sourceText.slice(0, 60000)}` : ''}

Include a mix of:
- Standard single-choice MCQs
- Multiple-answer questions
- True / False questions
- Short conceptual verification questions

Return a JSON array of objects with the exact schema:
[
  {
    "id": "q1",
    "question": "Clear examination question",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctOptionIndex": 0,
    "explanation": "Thorough explanation of why this choice is mathematically or logically correct, and why other options are incorrect.",
    "subject": "${subject}",
    "topic": "${topic || 'General'}",
    "difficulty": "${difficulty}",
    "type": "single",
    "sourceReferences": []
  }
]`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json'
        }
      });

      const parsed = JSON.parse(response.text || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        const questions = parsed.map((question: any) => ({
          ...question,
          sourceReferences: Array.isArray(question.sourceReferences) ? question.sourceReferences.map(String).filter((reference: string) => allowedSourceReferences.includes(reference)) : []
        }));
        if (allowedSourceReferences.length && questions.some((question: any) => !question.sourceReferences.length)) throw new Error('The AI returned a question without a verifiable page or slide citation.');
        return res.json({ questions, provider: 'gemini-3.8-flash' });
      }
    } catch (err: any) {
      console.warn('MCQ Gemini generation fallback:', err?.message);
    }
  }

  return res.status(503).json({ error: 'No AI provider is configured. Configure the OpenRouter key or Gemini key on the server.' });
});

// ----------------------------------------------------
// 10. TARGETED REMEDIATION & WEAK TOPIC CURE (/api/ai/remediate)
// Generates follow-up targeted questions targeting student mistakes
// ----------------------------------------------------
app.post('/api/ai/remediate', async (req: Request, res: Response) => {
  const { weakTopics = [], mistakes = [], subject = 'Computer Science' } = req.body;

  const topicsList = weakTopics.join(', ') || 'Core Algorithms & Data Structures';

  if (OR_KEY) {
    try {
      const text = await generateOpenRouterText(`A student struggled with these topics: ${topicsList}. Their mistakes were: ${JSON.stringify(mistakes.slice(0, 5))}. Generate four targeted remediation questions that address the misconceptions. Return only a JSON array; each item must have id, question, options (four strings), correctOptionIndex (0-3), explanation, and topic. Subject: ${subject}.`);
      const parsed = parseOpenRouterJsonArray(text, ['questions', 'remediationQuestions', 'items']);
      if (!Array.isArray(parsed) || !parsed.length) throw new Error('The model returned no remediation questions');
      return res.json({ remediationQuestions: parsed, provider: OR_MODEL });
    } catch (err: any) {
      console.error('OpenRouter remediation generation failed:', err?.message);
      return res.status(502).json({ error: err?.message || 'Remediation generation failed' });
    }
  }

  if (ai) {
    try {
      const prompt = `A student struggled with these specific academic topics in their latest exam: ${topicsList}.
Mistakes made: ${JSON.stringify(mistakes.slice(0, 5))}.

Generate 4 targeted remediation questions with detailed explanations specifically designed to cure their misconceptions on ${topicsList}.
Format as JSON array of { id, question, options, correctOptionIndex, explanation, topic }.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json' }
      });

      const parsed = JSON.parse(response.text || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        return res.json({ remediationQuestions: parsed, provider: 'gemini-3.8-flash' });
      }
    } catch (err: any) {}
  }

  return res.status(503).json({ error: 'No AI provider is configured. Configure OpenRouter or Gemini on the server.' });
});

// ----------------------------------------------------
// 11. PERSONALIZED ADAPTIVE LEARNING ROADMAP (/api/ai/roadmap)
// ----------------------------------------------------
app.post('/api/ai/roadmap', async (req: Request, res: Response) => {
  const {
    studentId,
    subject,
    completedTopics,
    weakTopics,
    studyMinutes
  } = req.body;

  if (typeof studentId !== 'string' || !studentId || studentId === 'guest'
    || typeof subject !== 'string' || !subject.trim()
    || !Array.isArray(completedTopics) || !Array.isArray(weakTopics)
    || !Number.isFinite(studyMinutes) || studyMinutes < 0) {
    return res.status(400).json({ error: 'A signed-in student and real roadmap evidence are required.' });
  }

  if (ai) {
    try {
      const prompt = `Create a concise study-plan explanation using only this supplied evidence. Do not invent a course topic, score, completion, resource, deadline, duration, or academic level. If evidence does not support an actionable task, return an empty dailyPlan. Return JSON with title, currentLevel set to "Not assessed", weeklyGoalHours set to 0, dailyPlan, milestones as an empty array unless verified topic data was explicitly supplied, and weakAreasTargeted copied only from the supplied weakTopics.\nEvidence: ${JSON.stringify({ subject, completedTopics, weakTopics, studyMinutes })}`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json' }
      });

      const parsed = JSON.parse(response.text || '{}');
      const safeRoadmap = {
        id: `road_${Date.now()}`, studentId, title: String(parsed.title || `${subject} study plan`),
        currentLevel: 'Not assessed', weeklyGoalHours: 0,
        dailyPlan: Array.isArray(parsed.dailyPlan) ? parsed.dailyPlan.filter((item: any) => item && typeof item.day === 'string' && Array.isArray(item.tasks) && item.tasks.every((task: unknown) => typeof task === 'string')) : [],
        milestones: [],
        weakAreasTargeted: weakTopics.filter((topic: unknown): topic is string => typeof topic === 'string'),
        generatedAt: new Date().toISOString()
      };
      return res.json({ roadmap: safeRoadmap });
    } catch (err: any) {
      console.error('Evidence-based roadmap generation failed:', err);
      return res.status(502).json({ error: 'Could not generate an explanation from the supplied evidence.' });
    }
  }
  return res.status(503).json({ error: 'No AI provider is configured; no sample roadmap will be generated.' });
});

// ----------------------------------------------------
// 13. MULTIPLAYER CHESS & QUIZ ROOMS
// ----------------------------------------------------
app.post('/api/rooms/chess/create', (req: Request, res: Response) => {
  const { hostId, hostName, customCode } = req.body;
  const code = (customCode || `CHESS-${Math.floor(100 + Math.random() * 900)}`).toUpperCase();

  const game = new Chess();
  const room: ChessRoom = {
    code,
    hostId: hostId || 'usr_host',
    hostName: hostName || 'White Player',
    fen: game.fen(),
    history: [],
    turn: 'w',
    status: 'waiting',
    updatedAt: Date.now()
  };

  chessRooms.set(code, room);
  res.json({ success: true, room });
});

app.post('/api/rooms/chess/join', (req: Request, res: Response) => {
  const { code, guestId, guestName } = req.body;
  const room = chessRooms.get((code || '').toUpperCase());

  if (!room) return res.status(404).json({ error: 'Chess room not found' });

  if (!room.guestId && room.hostId !== guestId) {
    room.guestId = guestId || 'usr_guest';
    room.guestName = guestName || 'Black Player';
    room.status = 'in_progress';
    room.updatedAt = Date.now();
  }

  res.json({ success: true, room });
});

app.get('/api/rooms/chess/:code', (req: Request, res: Response) => {
  const room = chessRooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json({ room });
});

app.post('/api/rooms/chess/:code/move', (req: Request, res: Response) => {
  const room = chessRooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });

  const { from, to, promotion = 'q' } = req.body;
  const game = new Chess(room.fen);

  try {
    const move = game.move({ from, to, promotion });
    if (!move) return res.status(400).json({ error: 'Illegal move' });

    room.fen = game.fen();
    room.history.push(move.san);
    room.turn = game.turn();
    room.lastMove = move;
    room.updatedAt = Date.now();

    if (game.isCheckmate()) room.status = 'checkmate';
    else if (game.isDraw()) room.status = 'draw';
    else room.status = 'in_progress';

    res.json({ success: true, room });
  } catch (err: any) {
    res.status(400).json({ error: 'Illegal move execution', details: err?.message });
  }
});

app.post('/api/rooms/quiz/create', (req: Request, res: Response) => {
  const { hostId, hostName, category, questions } = req.body;
  if (typeof hostId !== 'string' || !hostId || !Array.isArray(questions) || questions.length < 1
    || questions.some((item: any) => typeof item?.question !== 'string' || !Array.isArray(item.options) || item.options.length !== 4 || !Number.isInteger(item.correctOptionIndex))) {
    return res.status(400).json({ error: 'A real host account and generated question set are required.' });
  }
  const code = `QUIZ-${Math.floor(100 + Math.random() * 900)}`;

  const room: QuizRoom = {
    code,
    category: typeof category === 'string' ? category : '',
    questions,
    hostId,
    hostName: typeof hostName === 'string' && hostName ? hostName : 'Player',
    currentQIndex: 0,
    hostScore: 0,
    guestScore: 0,
    status: 'waiting',
    updatedAt: Date.now()
  };

  quizRooms.set(code, room);
  res.json({ success: true, room });
});

app.post('/api/rooms/quiz/join', (req: Request, res: Response) => {
  const { code, guestId, guestName } = req.body;
  const room = quizRooms.get((code || '').toUpperCase());

  if (!room) return res.status(404).json({ error: 'Quiz room not found' });

  if (!room.guestId && room.hostId !== guestId) {
    room.guestId = guestId;
    room.guestName = guestName || 'Player 2';
    room.status = 'active';
    room.updatedAt = Date.now();
  }

  res.json({ success: true, room });
});

app.get('/api/rooms/quiz/:code', (req: Request, res: Response) => {
  const room = quizRooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json({ room });
});

app.post('/api/rooms/quiz/:code/score', (req: Request, res: Response) => {
  const room = quizRooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });

  const { playerId, points, nextIndex } = req.body;
  if (playerId === room.hostId) {
    room.hostScore += points || 0;
  } else {
    room.guestScore += points || 0;
  }

  if (typeof nextIndex === 'number' && nextIndex > room.currentQIndex) {
    room.currentQIndex = nextIndex;
  }

  room.updatedAt = Date.now();
  res.json({ success: true, room });
});

// ----------------------------------------------------
// 9. DIU QUESTION BANK PROXY (/api/qbank/*)
// Fronts the public DIUQBank API (https://diuqbank.com —
// github.com/SourovCodes/DIUQBank). Public read-only data only;
// responses are cached briefly so browsing stays fast and we don't
// hammer the upstream service. No credentials are required or exposed.
// ----------------------------------------------------
// The original DIUQBank hostname now redirects its public website to OurDIU.
// Keep the API host configurable for deployments where the upstream changes.
const QBANK_BASE = (process.env.QBANK_API_URL || 'https://ourdiu.com').replace(/\/+$/, '');
const QBANK_PAPER_BASE = (process.env.QBANK_FILES_URL || 'https://files.ourdiu.com').replace(/\/+$/, '');

interface QbankCacheEntry {
  data: any;
  ts: number;
}
const qbankJsonCache = new Map<string, QbankCacheEntry>();
const QBANK_CACHE_TTL = 60 * 1000; // 60s for lists/details
const QBANK_TAXONOMY_TTL = 10 * 60 * 1000;

async function qbankFetchJson(upstreamPath: string, ttlMs: number): Promise<any> {
  const cacheKey = upstreamPath;
  const hit = qbankJsonCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.data;

  const res = await fetch(`${QBANK_BASE}${upstreamPath}`, {
    // Identify the public upstream origin. Requests are read-only and include
    // no user credentials or private data.
    headers: {
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Referer': `${QBANK_BASE}/`,
      'Origin': QBANK_BASE
    }
  });
  if (!res.ok) {
    // Keep the upstream status visible to the frontend so production-only
    // network blocks (for example a host-level 403) are distinguishable from
    // missing catalogue data or a NEXORA deployment failure.
    throw new Error(`DIUQBank upstream returned HTTP ${res.status}${res.status === 403 ? ' (the NEXORA server is not allowed by the upstream service)' : ''}`);
  }
  const data = await res.json();
  qbankJsonCache.set(cacheKey, { data, ts: Date.now() });
  return data;
}

// Allowlist of query params we forward to the upstream questions endpoint.
const QBANK_QUESTION_PARAMS = new Set([
  'page', 'pageSize', 'sort', 'departmentId', 'courseId', 'semesterId', 'examTypeId'
]);

app.get('/api/qbank/health', async (req: Request, res: Response) => {
  try {
    const data = await qbankFetchJson('/api/v1/health', 30 * 1000);
    res.json({ ok: true, upstream: QBANK_BASE, data });
  } catch (err: any) {
    res.status(502).json({ ok: false, upstream: QBANK_BASE, error: err?.message || 'Question bank unreachable' });
  }
});

app.get('/api/qbank/taxonomy', async (req: Request, res: Response) => {
  try {
    const data = await qbankFetchJson('/api/v1/taxonomy', QBANK_TAXONOMY_TTL);
    res.json(data);
  } catch (err: any) {
    res.status(502).json({ upstream: QBANK_BASE, error: err?.message || 'Failed to load question bank taxonomy' });
  }
});

app.get('/api/qbank/questions', async (req: Request, res: Response) => {
  try {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(req.query)) {
      if (QBANK_QUESTION_PARAMS.has(key) && typeof value === 'string') {
        params.set(key, value);
      }
    }
    const qs = params.toString();
    const data = await qbankFetchJson(`/api/v1/questions${qs ? `?${qs}` : ''}`, QBANK_CACHE_TTL);
    res.json(data);
  } catch (err: any) {
    res.status(502).json({ upstream: QBANK_BASE, error: err?.message || 'Failed to load questions' });
  }
});

app.get('/api/qbank/questions/:id', async (req: Request, res: Response) => {
  try {
    const id = encodeURIComponent(req.params.id);
    const data = await qbankFetchJson(`/api/v1/questions/${id}`, QBANK_CACHE_TTL);
    res.json(data);
  } catch (err: any) {
    res.status(502).json({ upstream: QBANK_BASE, error: err?.message || 'Failed to load question' });
  }
});

// Proxy a published paper PDF so downloads stay inside NEXORA and get a
// friendly filename. We resolve the upstream file URL from the question
// detail payload (fileUrl points at files.ourdiu.com).
const paperBufferCache = new Map<number, { buf: Buffer; ts: number; contentType: string }>();
const PAPER_CACHE_TTL = 30 * 60 * 1000;
const MAX_PAPER_BYTES = 25 * 1024 * 1024;

app.get('/api/qbank/papers/:submissionId/file', async (req: Request, res: Response) => {
  const submissionId = parseInt(req.params.submissionId, 10);
  if (!Number.isFinite(submissionId)) {
    return res.status(400).json({ error: 'Invalid submission id' });
  }

  try {
    const cached = paperBufferCache.get(submissionId);
    if (cached && Date.now() - cached.ts < PAPER_CACHE_TTL) {
      res.setHeader('Content-Type', cached.contentType || 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="diu-paper-${submissionId}.pdf"`);
      return res.send(cached.buf);
    }

    // Find which question owns this submission (cheap: submissions endpoint is
    // not public per-id, so scan is not possible — instead the client passes
    // the upstream file URL via the question detail's fileUrl). We accept an
    // optional ?u= param carrying the upstream file URL, validated against the
    // known file host to prevent open-proxy abuse.
    const upstream = typeof req.query.u === 'string' ? req.query.u : '';
    let fileUrl: URL;
    try {
      fileUrl = new URL(upstream);
    } catch {
      return res.status(400).json({ error: 'Missing or invalid paper URL' });
    }
    const allowedHosts = new Set([QBANK_PAPER_BASE.replace(/^https?:\/\//, ''), 'files.ourdiu.com']);
    if (fileUrl.protocol !== 'https:' || !allowedHosts.has(fileUrl.host)) {
      return res.status(400).json({ error: 'Paper URL host not allowed' });
    }

    const upstreamRes = await fetch(fileUrl.toString(), {
      headers: { 'User-Agent': 'NEXORA-DIU-Student-Platform/1.0' }
    });
    if (!upstreamRes.ok) {
      return res.status(502).json({ error: `Paper download failed upstream (${upstreamRes.status})` });
    }
    const contentType = upstreamRes.headers.get('content-type') || 'application/pdf';
    const buf = Buffer.from(await upstreamRes.arrayBuffer());
    if (buf.length > MAX_PAPER_BYTES) {
      return res.status(502).json({ error: 'Paper file too large to proxy' });
    }

    // Bound the cache size
    if (paperBufferCache.size > 200) {
      const oldest = paperBufferCache.keys().next().value;
      if (oldest !== undefined) paperBufferCache.delete(oldest);
    }
    paperBufferCache.set(submissionId, { buf, ts: Date.now(), contentType });

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="diu-paper-${submissionId}.pdf"`);
    res.send(buf);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'Failed to download paper' });
  }
});

// ----------------------------------------------------
// 10. OPENROUTER AI PROVIDER (/api/or/*)
// Official OpenRouter API (https://openrouter.ai/api/v1).
// The API key lives ONLY in server env (OPENROUTER_API_KEY) and is
// never sent to the browser. Per-user in-memory rate limits protect
// the shared key from abuse.
// ----------------------------------------------------
const OR_BASE = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const OR_KEY = process.env.OPENROUTER_API_KEY || '';
const OR_MODEL = process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-super-vl:free';
const configuredFallbackModels = (process.env.OPENROUTER_FALLBACK_MODELS || process.env.OPENROUTER_FALLBACK_MODEL || 'openrouter/free')
  .split(',').map((model) => model.trim()).filter(Boolean);
const OR_MODELS = Array.from(new Set([OR_MODEL, ...configuredFallbackModels]));
// Image transcription must never fall through to a text-only model. Only use
// configured model IDs whose published model family indicates visual input.
const OR_VISION_MODELS = OR_MODELS.filter((model) =>
  /(vision|(?:^|[-/])vl(?=[:./-]|$)|gemini|claude|gpt-4o|gpt-4\.1)/i.test(model)
);
const OR_FALLBACK_MODEL = OR_MODELS[1] || '';
const OR_REQUEST_TIMEOUT_MS = Math.max(15_000, Number(process.env.AI_REQUEST_TIMEOUT_MS) || 120_000);

function geminiParts(content: any): any[] {
  if (typeof content === 'string') return [{ text: content }];
  if (!Array.isArray(content)) return [];
  return content.flatMap((part: any): any[] => {
    if (part?.type === 'text' && typeof part.text === 'string') return [{ text: part.text }];
    const imageUrl = part?.image_url?.url;
    if (typeof imageUrl === 'string') {
      const match = imageUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
      if (match) return [{ inlineData: { mimeType: match[1], data: match[2] } }];
    }
    return [];
  });
}

async function generateGeminiChat(messages: any[], maxTokens?: number): Promise<string> {
  if (!ai) throw new Error('Gemini is not configured');
  const systemInstruction = messages
    .filter((message) => message?.role === 'system')
    .map((message) => typeof message.content === 'string' ? message.content : '')
    .filter(Boolean).join('\n\n');
  const contents = messages
    .filter((message) => message?.role === 'user' || message?.role === 'assistant')
    .map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: geminiParts(message.content)
    }))
    .filter((message) => message.parts.length > 0);
  const result = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    contents,
    config: {
      systemInstruction: systemInstruction || undefined,
      maxOutputTokens: maxTokens
    }
  });
  const text = result.text?.trim();
  if (!text) throw new Error('Gemini returned an empty response');
  return text;
}

const providerCooldowns = new Map<string, number>();
function providerIsAvailable(provider: string): boolean {
  const until = providerCooldowns.get(provider) || 0;
  if (until <= Date.now()) {
    providerCooldowns.delete(provider);
    return true;
  }
  return false;
}

function noteProviderRateLimit(provider: string, response: globalThis.Response) {
  if (response.status !== 429) return;
  const retryAfter = Number(response.headers.get('retry-after'));
  // When a provider omits Retry-After, keep a short, explicitly estimated cooldown.
  const cooldownMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 60_000;
  providerCooldowns.set(provider, Date.now() + cooldownMs);
}

function eligibleModelFailoverStatus(status: number): boolean {
  return [401, 402, 403, 404, 408, 429].includes(status) || status >= 500;
}

async function generateGroqChat(messages: any[], maxTokens = 4096): Promise<string> {
  if (!GROQ_API_KEY) throw new Error('Groq is not configured');
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: GROQ_MODEL, messages, max_tokens: maxTokens, stream: false }),
    signal: AbortSignal.timeout(OR_REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    noteProviderRateLimit('groq', response);
    const payload: any = await response.json().catch(() => ({}));
    throw new Error(payload?.error?.message || `Groq request failed (${response.status})`);
  }
  const payload: any = await response.json().catch(() => ({}));
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('Groq returned an empty response');
  return text.trim();
}

async function generateGroqText(prompt: string): Promise<string> {
  return generateGroqChat([
    { role: 'system', content: 'You are a careful university study assistant. Follow the requested output format exactly and ground answers in the supplied study material.' },
    { role: 'user', content: prompt }
  ], 8192);
}

function sendBufferedSse(res: Response, text: string, model: string) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

async function generateOpenRouterText(prompt: string, jsonObject = false): Promise<string> {
  const failures: string[] = [];
  if (OR_KEY && providerIsAvailable('openrouter')) {
    const response = await fetch(`${OR_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OR_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'NEXORA'
      },
      body: JSON.stringify({
        models: OR_MODELS,
        stream: false,
        messages: [
          { role: 'system', content: 'You are a careful university study assistant. Follow the requested output format exactly and ground answers in the supplied study material.' },
          { role: 'user', content: prompt }
        ],
        max_tokens: 8192,
        temperature: jsonObject ? 0.1 : 0.35,
        ...(jsonObject ? { response_format: { type: 'json_object' } } : {})
      }),
      signal: AbortSignal.timeout(OR_REQUEST_TIMEOUT_MS)
    });
    const payload: any = await response.json().catch(() => ({}));
    if (response.ok) {
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) return content.trim();
      failures.push('OpenRouter returned an empty response');
    } else {
      noteProviderRateLimit('openrouter', response);
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      failures.push(`OpenRouter: ${detail}`);
      if (!eligibleModelFailoverStatus(response.status)) throw new Error(`OpenRouter request failed: ${detail}`);
    }
  } else if (OR_KEY) {
    failures.push('OpenRouter is cooling down after a rate limit response');
  }

  if (ai && providerIsAvailable('gemini')) {
    try {
      return await generateGeminiChat([
        { role: 'system', content: 'You are a careful university study assistant. Follow the requested output format exactly and ground answers in the supplied study material.' },
        { role: 'user', content: prompt }
      ], 8192);
    } catch (error: any) {
      failures.push(`Gemini: ${error?.message || 'request failed'}`);
    }
  }

  if (GROQ_API_KEY && providerIsAvailable('groq')) {
    try { return await generateGroqText(prompt); }
    catch (error: any) { failures.push(`Groq: ${error?.message || 'request failed'}`); }
  }

  throw new Error(failures.length ? `All configured AI providers failed. ${failures.join(' · ')}` : 'No AI provider is available. Configure OpenRouter, Gemini, or Groq on the server.');
}

function parseOpenRouterJsonArray(text: string, fieldNames: string[] = []): any[] {
  const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  let value: any;
  try {
    value = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start < 0 || end <= start) throw new Error('The model did not return valid JSON');
    value = JSON.parse(cleaned.slice(start, end + 1));
  }
  if (Array.isArray(value)) return value;
  for (const field of fieldNames) {
    if (Array.isArray(value?.[field])) return value[field];
  }
  throw new Error('The model returned JSON in an unexpected format');
}

interface OrUsage {
  count: number;
  resetAt: number;
}
const orUsageChat = new Map<string, OrUsage>();
const orUsageDocs = new Map<string, OrUsage>();

function orRateLimit(store: Map<string, OrUsage>, userId: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const rec = store.get(userId);
  if (!rec || now > rec.resetAt) {
    store.set(userId, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (rec.count >= limit) return false;
  rec.count += 1;
  return true;
}

function orUserId(req: Request, bodyUser?: string): string {
  return (typeof bodyUser === 'string' && bodyUser) || req.headers['x-nexora-user'] as string || 'guest';
}

app.get('/api/or/status', (req: Request, res: Response) => {
  res.json({
    configured: Boolean(OR_KEY),
    model: OR_MODEL,
    fallbackModel: OR_FALLBACK_MODEL,
    models: OR_MODELS,
    baseUrl: OR_BASE
  });
});

// Streaming chat completions — pipes OpenRouter SSE straight to the client.
app.post('/api/or/chat', async (req: Request, res: Response) => {
  const { messages, maxTokens, temperature, userId } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }
  const uid = orUserId(req, userId);
  // 60 chat requests per user per hour
  if (!orRateLimit(orUsageChat, uid, 60, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Rate limit reached — please wait before sending more messages.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('AI request timed out')), OR_REQUEST_TIMEOUT_MS);
  res.once('close', () => {
    if (!res.writableEnded) controller.abort(new Error('Student disconnected'));
  });
  const sendChat = async () => {
    return fetch(`${OR_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OR_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'NEXORA'
      },
      body: JSON.stringify({
        models: OR_MODELS,
        stream: true,
        messages,
        max_tokens: maxTokens || 4096,
        temperature: typeof temperature === 'number' ? temperature : 0.7
      }),
      signal: controller.signal
    });
  };

  try {
    let upstream: globalThis.Response | null = null;
    if (OR_KEY && providerIsAvailable('openrouter')) upstream = await sendChat();
    // OpenRouter selects the first eligible model in this configured list and
    // can move to the next one when the preferred model/provider is unavailable.
    if (upstream && !upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      let detail = errText.slice(0, 500);
      try { detail = JSON.parse(errText)?.error?.message || detail; } catch { /* keep bounded provider detail */ }
      noteProviderRateLimit('openrouter', upstream);
      if (!eligibleModelFailoverStatus(upstream.status)) {
        return res.status(upstream.status).json({ error: `OpenRouter request failed (${upstream.status})`, detail });
      }
      console.warn(`OpenRouter rejected chat with ${upstream.status}; trying configured secondary providers.`);
    }

    if (!upstream || !upstream.ok) {
      const fallbackErrors: string[] = [];
      if (ai && providerIsAvailable('gemini')) {
        try {
          const fallbackText = await generateGeminiChat(messages, maxTokens);
          if (res.destroyed) return;
          return sendBufferedSse(res, fallbackText, process.env.GEMINI_MODEL || 'gemini-3.8-flash');
        } catch (fallbackError: any) {
          fallbackErrors.push(`Gemini: ${fallbackError?.message || 'request failed'}`);
          console.error('Gemini chat failover failed:', fallbackError?.message);
        }
      }

      const containsImage = messages.some((message: any) => Array.isArray(message?.content) && message.content.some((part: any) => part?.type === 'image_url'));
      if (GROQ_API_KEY && providerIsAvailable('groq') && !containsImage) {
        try {
          const fallbackText = await generateGroqChat(messages, maxTokens || 4096);
          if (res.destroyed) return;
          return sendBufferedSse(res, fallbackText, GROQ_MODEL);
        } catch (fallbackError: any) {
          fallbackErrors.push(`Groq: ${fallbackError?.message || 'request failed'}`);
          console.error('Groq chat failover failed:', fallbackError?.message);
        }
      }

      return res.status(503).json({
        error: containsImage && GROQ_API_KEY && !ai
          ? 'The primary AI is unavailable. Image questions need a configured vision-capable fallback; text-only Groq fallback was skipped.'
          : 'NEXORA AI is temporarily unavailable. Please try again shortly.',
        providers: fallbackErrors
      });
    }

    const reader = upstream.body?.getReader();
    if (!reader) return res.status(502).json({ error: 'OpenRouter opened the request but returned no response stream.' });
    const decoder = new TextDecoder();
    let pending = '';
    let visibleText = false;
    let streamProblem = '';
    let activeModel = OR_MODEL;
    const writeVisibleChunk = (payload: any) => {
      if (payload?.error) { streamProblem = payload.error?.message || String(payload.error); return; }
      activeModel = payload?.model || activeModel;
      const text = visibleAssistantText(payload);
      if (!text) return;
      if (!visibleText) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        visibleText = true;
      }
      res.write(`data: ${JSON.stringify({ model: activeModel, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`);
    };
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split(/\r?\n/);
        pending = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const raw = trimmed.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          try { writeVisibleChunk(JSON.parse(raw)); } catch (error: any) {
            if (error instanceof SyntaxError) continue;
            throw error;
          }
        }
      }
      pending += decoder.decode();
      if (pending.trim().startsWith('data:')) {
        const raw = pending.trim().slice(5).trim();
        if (raw && raw !== '[DONE]') {
          try { writeVisibleChunk(JSON.parse(raw)); } catch { /* A trailing incomplete SSE event is ignored. */ }
        }
      }
    } catch (error: any) {
      streamProblem = error?.message || 'OpenRouter stream ended unexpectedly';
      console.warn('OpenRouter stream did not complete:', streamProblem);
    } finally {
      reader.releaseLock();
    }
    if (visibleText) {
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }

    const fallbackErrors = [streamProblem || 'OpenRouter returned no visible answer text.'];
    console.warn('OpenRouter returned an empty visible stream; trying the configured fallback providers.');
    if (ai && providerIsAvailable('gemini')) {
      try {
        const fallbackText = await generateGeminiChat(messages, maxTokens);
        if (res.destroyed) return;
        return sendBufferedSse(res, fallbackText, process.env.GEMINI_MODEL || 'gemini-3.8-flash');
      } catch (fallbackError: any) {
        fallbackErrors.push(`Gemini: ${fallbackError?.message || 'request failed'}`);
        console.error('Gemini empty-stream failover failed:', fallbackError?.message);
      }
    }
    const containsImage = messages.some((message: any) => Array.isArray(message?.content) && message.content.some((part: any) => part?.type === 'image_url'));
    if (GROQ_API_KEY && providerIsAvailable('groq') && !containsImage) {
      try {
        const fallbackText = await generateGroqChat(messages, maxTokens || 4096);
        if (res.destroyed) return;
        return sendBufferedSse(res, fallbackText, GROQ_MODEL);
      } catch (fallbackError: any) {
        fallbackErrors.push(`Groq: ${fallbackError?.message || 'request failed'}`);
        console.error('Groq empty-stream failover failed:', fallbackError?.message);
      }
    }
    return res.status(503).json({
      error: containsImage && !ai
        ? 'OpenRouter returned no answer, and no configured vision-capable fallback is available for this image question.'
        : 'The configured AI providers returned no visible answer. Your question and document context were preserved; please retry shortly.',
      providers: fallbackErrors
    });
  } catch (err: any) {
    console.error('OpenRouter chat error:', err?.message);
    if (controller.signal.aborted && res.destroyed) return;
    if (!res.headersSent) {
      const timedOut = controller.signal.aborted;
      res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'AI request timed out. Please retry.' : (err?.message || 'OpenRouter stream failed') });
    } else {
      res.end();
    }
  } finally {
    clearTimeout(timeout);
  }
});

// Document AI: extract text / summarize / Q&A / MCQ generation.
// Accepts base64 file + type: pdf | docx | pptx.
app.post('/api/or/document', async (req: Request, res: Response) => {
  if (!OR_KEY) {
    return res.status(503).json({ error: 'OpenRouter is not configured on this server' });
  }
  const { fileName, fileBase64, fileType, action = 'extract', question, count, difficulty, userId } = req.body || {};
  if (!fileBase64 || !fileName) {
    return res.status(400).json({ error: 'fileName and fileBase64 are required' });
  }
  const uid = orUserId(req, userId);
  // 30 document operations per user per hour
  if (!orRateLimit(orUsageDocs, uid, 30, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Document AI rate limit reached — please try again later.' });
  }

  const ext = (String(fileName).split('.').pop() || '').toLowerCase();
  const kind = ['pdf', 'docx', 'pptx', 'ppt'].includes(ext) ? ext : (fileType || ext);
  const cleanB64 = String(fileBase64).replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanB64, 'base64');

  try {
    let extractedText = '';
    let usedNativeFile = false;
    const extractionWarnings: string[] = [];
    const structuredPages: Array<ExtractedDocumentPage & { images?: Array<{ name: string; mimeType: string; base64: string }> }> = [];
    const asMarkedText = (items: Array<{ pageNumber: number; title?: string; text: string }>, kind: 'Page'|'Slide'|'Sheet'|'Rows'|'Section') =>
      items.map((page) => `[${kind} ${page.pageNumber}${page.title ? `: ${page.title.replace(/[\r\n\]]/g, ' ')}` : ''}]\n${page.text}`).join('\n\n');

    if (['txt', 'md', 'markdown'].includes(kind)) {
      extractedText = buffer.toString('utf8').replace(/^\uFEFF/, '');
    } else if (kind === 'csv') {
      const rows = buffer.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
      const chunkSize = 80;
      for (let offset = 0; offset < rows.length; offset += chunkSize) {
        const first = offset + 1, last = Math.min(rows.length, offset + chunkSize);
        structuredPages.push({ pageNumber: first, citationLabel: `Rows ${first}–${last}`, title: `CSV rows ${first}–${last}`, text: rows.slice(offset, offset + chunkSize).join('\n') });
      }
      extractedText = structuredPages.map((page) => `[Rows ${page.pageNumber}: ${page.title}]\n${page.text}`).join('\n\n');
    } else if (['png', 'jpg', 'jpeg', 'webp'].includes(kind)) {
      const mime = kind === 'png' ? 'image/png' : kind === 'webp' ? 'image/webp' : 'image/jpeg';
      const vision = await fetch(`${OR_BASE}/chat/completions`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${OR_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000', 'X-Title': 'NEXORA' },
        body: JSON.stringify({ models: OR_MODELS, messages: [
          { role: 'system', content: 'Transcribe visible text faithfully. Describe educational diagrams, charts and formulas only from visible evidence. Mark uncertainty. Do not invent missing content.' },
          { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:${mime};base64,${cleanB64}` } }, { type: 'text', text: `Extract text and describe visible visual content from ${fileName}.` }] }
        ], max_tokens: 8192, temperature: 0.1 })
      });
      if (!vision.ok) return res.status(vision.status).json({ error: `Image OCR failed (${vision.status})`, detail: (await vision.text().catch(() => '')).slice(0, 400) });
      const visionData: any = await vision.json();
      extractedText = typeof visionData?.choices?.[0]?.message?.content === 'string' ? visionData.choices[0].message.content : '';
      if (!extractedText.trim()) return res.status(422).json({ error: 'No readable text or visual description was returned for this image.' });
      extractionWarnings.push('Image text and visual descriptions were generated by AI; verify uncertain handwriting and diagrams against the original.');
    } else if (kind === 'docx') {
      const sections = await extractDocxSections(buffer);
      structuredPages.push(...sections);
      extractedText = asMarkedText(sections, 'Section');
      if (sections.some((section) => section.hasImages)) extractionWarnings.push('Word headings, paragraphs, lists and tables were extracted; embedded images were detected but not visually analyzed by this text pipeline.');
    } else if (kind === 'pptx') {
      const slides = await extractPptxSlides(buffer);
      structuredPages.push(...slides);
      extractedText = asMarkedText(slides, 'Slide');
      const embedded = slides.flatMap((slide) => slide.images.map((image) => ({ slideNumber: slide.pageNumber, ...image })));
      const visionImages = embedded.filter((image) => image.mimeType.startsWith('image/') && image.mimeType !== 'image/svg+xml').slice(0, 8);
      if (embedded.length > visionImages.length) extractionWarnings.push(`Vision processing used ${visionImages.length} of ${embedded.length} embedded images because of size/provider limits.`);
      if (visionImages.length) {
        try {
          const parts: any[] = [{ type: 'text', text: `Describe only visible educational content and transcribe readable text. Mark uncertainty. Return blocks exactly as [Slide N] on a line followed by the description. Images: ${visionImages.map((image) => `[Slide ${image.slideNumber} | ${image.name}]`).join('; ')}` }];
          for (const image of visionImages) parts.push({ type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.base64}` } });
          const vision = await fetch(`${OR_BASE}/chat/completions`, {
            method: 'POST', headers: { 'Authorization': `Bearer ${OR_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000', 'X-Title': 'NEXORA' },
            body: JSON.stringify({ models: OR_MODELS, messages: [
              { role: 'system', content: 'You are a careful presentation vision extractor. Ground every statement in pixels; do not guess slide titles or unseen content.' },
              { role: 'user', content: parts }
            ], max_tokens: 5000, temperature: 0.1 })
          });
          if (!vision.ok) throw new Error(`Vision provider returned ${vision.status}`);
          const data: any = await vision.json();
          const visualText = typeof data?.choices?.[0]?.message?.content === 'string' ? data.choices[0].message.content : '';
          const blocks: RegExpMatchArray[] = Array.from(visualText.matchAll(/\[Slide\s+(\d+)\]\s*([\s\S]*?)(?=\n\[Slide\s+\d+\]|$)/gi));
          for (const block of blocks) {
            const page = structuredPages.find((item) => item.pageNumber === Number(block[1]));
            if (page && block[2].trim()) page.text += `\n\nAI visual description (verify against slide):\n${block[2].trim()}`;
          }
          if (blocks.length) {
            extractedText = asMarkedText(structuredPages, 'Slide');
            extractionWarnings.push('Embedded visuals were described by AI; verify fine details against the original slides.');
          } else extractionWarnings.push('Embedded images were detected but the vision provider returned no slide-labeled descriptions.');
        } catch (error: any) {
          extractionWarnings.push(`Embedded images were detected but could not be analyzed by the configured vision provider (${error?.message || 'request failed'}).`);
        }
      }
    } else if (kind === 'xlsx') {
      const sheets = await extractXlsxSheets(buffer);
      structuredPages.push(...sheets);
      extractedText = asMarkedText(sheets, 'Sheet');
    } else if (kind === 'pdf') {
      const pages = await extractPdfPages(buffer);
      structuredPages.push(...pages);
      if (pages.some((page) => !page.text.includes('No selectable text found'))) extractedText = asMarkedText(pages, 'Page');
      else extractionWarnings.push('No selectable text was found. Asking the configured document-capable model to extract scanned pages.');

      // Mathematical PDFs often have selectable text whose reading order has
      // lost fraction bars, superscripts, primes, or equation signs. Validate
      // those pages against a rendered image before saving their text context.
      const mathSignal = /\b(?:problem|solve|differential|equation|integral|matrix|vector|statistics|laplace|fourier|derivative|ode|ivp)\b|[∫∑√∂∆∇∞≤≥≠±]|[\uE000-\uF8FF]/i;
      // Escalate mathematical pages and pages with no usable text. The latter
      // catches scanned pages even when other pages in the same PDF extract well.
      const visualCheckPages = pages.filter((page) => {
        const text = String(page.text || '').trim();
        return !text || /�/.test(text) || mathSignal.test(`${page.title || ''}\n${text}`);
      });
      const mathPageCount = visualCheckPages.filter((page) => mathSignal.test(`${page.title || ''}\n${page.text}`)).length;
      if (visualCheckPages.length && OR_VISION_MODELS.length) {
        try {
          const parserModule: any = await import('pdf-parse');
          const parser = new parserModule.PDFParse({ data: buffer });
          let screenshots: any[] = [];
          try {
            const selected = visualCheckPages.slice(0, 12).map((page) => page.pageNumber);
            const rendered = await parser.getScreenshot({ partial: selected, desiredWidth: 1400, imageDataUrl: false });
            screenshots = rendered.pages || [];
          } finally { await parser.destroy?.(); }

          for (let offset = 0; offset < screenshots.length; offset += 3) {
            const batch = screenshots.slice(offset, offset + 3);
            const content: any[] = [{ type: 'text', text:
              `Transcribe all readable educational content from these original PDF page images. For each image, return a block beginning exactly [Page N] using the supplied page number, then the section headings, paragraphs, tables and numbered problem statements in reading order. Preserve every mathematical sign, coefficient, exponent, subscript, prime, derivative, integral, fraction, radical, Greek letter, matrix and variable. Typeset equations in LaTeX where possible. Do not solve or normalize the problem. Do not guess: write [unclear: ...] for any ambiguous symbol and state the visible alternatives. Use the image as the authority; extracted text is included only to help spot reading-order errors.\n\n` +
              batch.map((image) => `[Page ${image.pageNumber}] Existing PDF text for comparison:\n${pages.find((page) => page.pageNumber === image.pageNumber)?.text || ''}`).join('\n\n') }];
            for (const image of batch) {
              content.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from(image.data).toString('base64')}` } });
            }
            const vision = await fetch(`${OR_BASE}/chat/completions`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${OR_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000', 'X-Title': 'NEXORA' },
              body: JSON.stringify({ models: OR_VISION_MODELS, messages: [
                { role: 'system', content: 'You are a mathematical document transcription and verification system. Copy only what is visibly present. Never infer a missing sign or coefficient. Preserve uncertainty explicitly.' },
                { role: 'user', content }
              ], max_tokens: 7000, temperature: 0.1 }),
              signal: AbortSignal.timeout(OR_REQUEST_TIMEOUT_MS)
            });
            if (!vision.ok) {
              noteProviderRateLimit('openrouter', vision);
              throw new Error(`Vision transcription provider returned HTTP ${vision.status}`);
            }
            const payload: any = await vision.json().catch(() => ({}));
            const transcript = payload?.choices?.[0]?.message?.content;
            if (typeof transcript !== 'string' || !transcript.trim()) throw new Error('Vision transcription returned no text.');
            const blocks = Array.from(transcript.matchAll(/\[Page\s+(\d+)\]\s*([\s\S]*?)(?=\n\[Page\s+\d+\]|$)/gi));
            for (const block of blocks) {
              const page = structuredPages.find((item) => item.pageNumber === Number(block[1]));
              if (page && block[2].trim()) page.text += `\n\nImage-verified transcription (use this where it differs from extracted text; uncertainty is marked):\n${block[2].trim()}`;
            }
            if (!blocks.length) throw new Error('Vision transcription did not return page-numbered blocks.');
          }
          extractedText = asMarkedText(structuredPages, 'Page');
          extractionWarnings.push(`Page images were checked with a vision-capable provider (${Math.min(visualCheckPages.length, 12)} pages, including ${mathPageCount} pages flagged as mathematical). Review any [unclear] markers against the original.`);
          if (visualCheckPages.length > 12) extractionWarnings.push('Only the first 12 pages requiring visual review were checked. Remaining pages retain selectable-text extraction.');
        } catch (error: any) {
          // Keep any successful earlier batch if a later visual request fails.
          const hasVisualTranscription = structuredPages.some((page) => page.text.includes('Image-verified transcription'));
          if (hasVisualTranscription) extractedText = asMarkedText(structuredPages, 'Page');
          extractionWarnings.push(`PDF page images could not be verified (${error?.message || 'vision request failed'}); native extracted text is retained and may omit scanned content or contain equation-layout errors.`);
        }
      } else if (visualCheckPages.length) {
        extractionWarnings.push('Some PDF pages need visual review, but no configured vision-capable model is available. Scanned pages may remain unreadable and mathematical layout may be inaccurate.');
      }
    } else {
      return res.status(415).json({ error: `Unsupported document type: ${kind}. Supported: PDF, PPTX, DOCX, TXT, Markdown, CSV, XLSX and common images.` });
    }

    // Build the prompt for the model
    const docLabel = fileName;
    const truncated = extractedText;
    const sourceSections = extractedText.match(/[\s\S]{1,18000}/g) || [];

    let systemPrompt = '';
    let userPrompt = '';

    if (action === 'summary') {
      systemPrompt = 'You are NEXORA, an academic assistant for DIU students. Summarize documents clearly with headings, key points, formulas and definitions.';
      userPrompt = extractedText
        ? `Summarize this document "${docLabel}":\n\n${truncated}`
        : `Summarize the attached document "${docLabel}".`;
    } else if (action === 'qa') {
      systemPrompt = 'You are @NEXORA AI, an academic tutor. Answer using only the supplied document. Explain reasoning clearly, cite page/slide/section labels that are present in the text, and quote short supporting phrases when helpful. If the source does not contain enough evidence, say that explicitly; do not guess or invent citations.';
      const queryTokens = extractKeywords(question || 'key concepts summary');
      const rankedSections = sourceSections.map((content, index) => {
        const tokens = extractKeywords(content);
        const overlap = queryTokens.reduce((sum, token) => sum + (tokens.includes(token) ? 1 : 0), 0);
        return { content, index, score: overlap };
      }).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, 5).sort((a, b) => a.index - b.index);
      const retrieved = rankedSections.map(({ content, index }) => `[Source: ${docLabel} | extracted section ${index + 1}]\n${content}`).join('\n\n');
      userPrompt = extractedText
        ? `Question: ${question || 'Summarize the key points.'}\n\nRelevant source sections retrieved from the complete extracted document "${docLabel}":\n${retrieved}`
        : `Answer this question about the attached document "${docLabel}": ${question || 'Summarize the key points.'}`;
    } else if (action === 'mcq') {
      systemPrompt = 'You are NEXORA, an exam generator for DIU students. Generate high-quality MCQs. Output ONLY a JSON array, no markdown fences.';
      const mcqSections = sourceSections.length <= 5 ? sourceSections : Array.from({ length: 5 }, (_, i) => sourceSections[Math.floor(i * (sourceSections.length - 1) / 4)]);
      userPrompt = `Generate ${count || 5} ${difficulty || 'medium'} difficulty MCQs based only on the supplied representative sections sampled across the entire extracted document. Cover distinct concepts and do not invent facts.\n\nDocument "${docLabel}":\n${mcqSections.map((section, i) => `[Extracted section ${i + 1}]\n${section}`).join('\n\n')}\n\nReturn JSON array: [{"question":"...","options":["A","B","C","D"],"correctOptionIndex":0,"explanation":"...","topic":"...","source":"section label"}]`;
    } else {
      // 'extract' — return extracted text (or ask model to structure it if empty)
      if (extractedText.trim()) {
        return res.json({
          success: true,
          action,
          extractedText: truncated,
          charCount: extractedText.length,
          provider: 'local-extraction',
          extractionWarnings
        });
      }
      systemPrompt = 'You are @NEXORA AI document OCR. Extract all readable text faithfully, preserving headings, equations, code, lists and tables. Do not summarize or invent text. Mark unreadable parts as [unclear].';
      userPrompt = `Extract all readable text, headings, formulas and tables from the attached document "${docLabel}". Preserve source locations: use [Slide N: title] markers for presentations and [Page N] markers for PDFs. Do not invent locations or claim unreadable content was extracted.`;
    }

    // If local extraction produced text, we can still route summary/qa/mcq through the model.
    // For PDF/PPTX where local extraction failed, send the file natively.
    const messages: any[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: [] as any[] }
    ];

    if (!extractedText.trim() && (kind === 'pdf' || kind === 'pptx' || kind === 'ppt' || kind === 'docx')) {
      const mime = kind === 'pdf' ? 'application/pdf' : kind === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      messages[1].content.push({
        type: 'file',
        file: { filename: fileName, file_data: `data:${mime};base64,${cleanB64}` }
      });
      usedNativeFile = true;
    }
    messages[1].content.push({ type: 'text', text: userPrompt });
    if (messages[1].content.length === 1) messages[1].content = userPrompt;

    const wantsJson = action === 'mcq';
    const upstream = await fetch(`${OR_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OR_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'NEXORA'
      },
      body: JSON.stringify({
        models: OR_MODELS,
        messages,
        max_tokens: 8192,
        temperature: action === 'mcq' ? 0.5 : 0.4,
        ...(wantsJson ? { response_format: { type: 'json_object' } } : {})
      })
    });

    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => '')).slice(0, 500);
      // If native file input isn't supported, retry with extractedText-only prompt
      if (usedNativeFile && extractedText === '') {
        // already tried; report honestly
      }
      return res.status(upstream.status).json({ error: `OpenRouter document request failed (${upstream.status})`, detail });
    }

    const data = await upstream.json();
    let text: string = data?.choices?.[0]?.message?.content || '';

    // If the model wrapped JSON in prose, try to salvage the array/object
    let parsedQuestions: any[] | null = null;
    if (action === 'mcq') {
      try {
        const match = text.match(/\[[\s\S]*\]/);
        parsedQuestions = JSON.parse(match ? match[0] : text);
      } catch {
        parsedQuestions = null;
      }
    }

    res.json({
      success: true,
      action,
      text,
      questions: parsedQuestions,
      extractedText: extractedText ? truncated : undefined,
      usedNativeFile,
      provider: data?.model || OR_MODEL,
      usage: data?.usage || null,
      extractionWarnings
    });
  } catch (err: any) {
    console.error('OpenRouter document error:', err?.message);
    res.status(500).json({ error: err?.message || 'Document AI processing failed' });
  }
});

// ----------------------------------------------------
// GOOGLE DRIVE PRIVATE STUDY BACKUPS
// Uses a separate, least-privilege OAuth grant (drive.file) so the app only
// manages Drive files it creates. Supabase stores encrypted refresh tokens and
// per-user file references; the study content itself lives in the user's Drive.
// ----------------------------------------------------
const driveSupabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const driveSupabaseAnon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const driveSupabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const driveGoogleClientId = process.env.GOOGLE_DRIVE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '';
const driveGoogleClientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '';
const driveEncryptionKey = process.env.DRIVE_TOKEN_ENCRYPTION_KEY || '';
const driveAppUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const driveRedirectUri = `${driveAppUrl}/api/drive/oauth/callback`;
const driveRateLimits = new Map<string, number[]>();
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_MAX_MODULE_BYTES = 8 * 1024 * 1024;

const DRIVE_BACKUP_KEYS = [
  'flashcards', 'notes', 'learning-progress', 'question-bank', 'document-library'
] as const;

function driveReady(): boolean {
  return Boolean(
    driveSupabaseUrl && driveSupabaseAnon && driveSupabaseServiceKey &&
    driveGoogleClientId && driveGoogleClientSecret && /^[a-fA-F0-9]{64}$/.test(driveEncryptionKey)
  );
}

function encryptDriveToken(token: string): string {
  if (!/^[a-fA-F0-9]{64}$/.test(driveEncryptionKey)) throw new Error('Drive token encryption is not configured.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(driveEncryptionKey, 'hex'), iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [iv.toString('hex'), cipher.getAuthTag().toString('hex'), ciphertext.toString('hex')].join(':');
}

function decryptDriveToken(value: string): string {
  const [ivHex, tagHex, ciphertextHex] = value.split(':');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(driveEncryptionKey, 'hex'), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextHex, 'hex')), decipher.final()]).toString('utf8');
}

async function verifiedDriveUser(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !driveSupabaseUrl || !driveSupabaseAnon) return null;
  const response = await fetch(`${driveSupabaseUrl}/auth/v1/user`, {
    headers: { apikey: driveSupabaseAnon, Authorization: `Bearer ${token}` }
  });
  if (!response.ok) return null;
  const user: any = await response.json();
  return user?.id ? { id: user.id, email: user.email } : null;
}

async function driveDb(pathname: string, init: RequestInit = {}): Promise<any> {
  if (!driveSupabaseUrl || !driveSupabaseServiceKey) throw new Error('Supabase server settings are missing.');
  const response = await fetch(`${driveSupabaseUrl}/rest/v1/${pathname}`, {
    ...init,
    headers: {
      apikey: driveSupabaseServiceKey,
      Authorization: `Bearer ${driveSupabaseServiceKey}`,
      'Content-Type': 'application/json',
      ...init.headers
    }
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    console.error('Drive metadata database request failed:', response.status, detail);
    throw new Error(response.status === 401 || response.status === 403
      ? 'Supabase rejected the server key. Check that SUPABASE_SERVICE_ROLE_KEY belongs to the same project as SUPABASE_URL.'
      : response.status === 404 || detail.includes('PGRST205')
        ? pathname.includes('study_materials') || pathname.includes('study_storage_jobs')
          ? 'Study Library tables are missing. Apply supabase/migrations/20261110120000_drive_first_study_library.sql in this Supabase project.'
          : 'Drive tables are missing. Apply supabase/migrations/20261107_drive_backup.sql in this Supabase project.'
        : 'Could not save Google Drive connection records in Supabase. Check the Drive migration and server settings.');
  }
  if (response.status === 204) return null;
  return response.json().catch(() => null);
}

async function driveConnection(userId: string): Promise<any | null> {
  const rows = await driveDb(`drive_connections?user_id=eq.${encodeURIComponent(userId)}&select=user_id,google_email,encrypted_refresh_token,connected,updated_at&limit=1`);
  return rows?.[0] || null;
}

async function driveAccessToken(userId: string): Promise<string> {
  const connection = await driveConnection(userId);
  if (!connection?.connected || !connection.encrypted_refresh_token) throw new Error('Connect Google Drive first.');
  const refreshToken = decryptDriveToken(connection.encrypted_refresh_token);
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: driveGoogleClientId,
      client_secret: driveGoogleClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  });
  const tokens: any = await response.json().catch(() => ({}));
  if (!response.ok || !tokens.access_token) {
    if (tokens.error === 'invalid_grant') {
      await driveDb(`drive_connections?user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH', body: JSON.stringify({ connected: false, encrypted_refresh_token: null, updated_at: new Date().toISOString() })
      });
      throw new Error('Google Drive access expired or was revoked. Please connect Drive again.');
    }
    throw new Error('Could not refresh Google Drive access. Please try again.');
  }
  return tokens.access_token;
}

function driveRateAllowed(userId: string): boolean {
  const now = Date.now();
  const recent = (driveRateLimits.get(userId) || []).filter((time) => now - time < 60_000);
  if (recent.length >= 20) return false;
  recent.push(now);
  driveRateLimits.set(userId, recent);
  return true;
}

async function googleDriveRequest(accessToken: string, url: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...init.headers }
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 400);
    console.error('Google Drive API request failed:', response.status, detail);
    let reason = '';
    try { const payload = JSON.parse(detail); reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || payload?.error?.message || ''; } catch {}
    const code = /storageQuotaExceeded/i.test(`${reason} ${detail}`) ? 'storageQuotaExceeded'
      : /rateLimitExceeded|userRateLimitExceeded/i.test(`${reason} ${detail}`) ? 'rateLimitExceeded'
        : response.status === 401 || response.status === 403 ? 'drivePermissionDenied' : 'driveRequestFailed';
    throw Object.assign(new Error(code === 'storageQuotaExceeded' ? 'Your Google Drive storage is full. NEXORA could not save this material to your Drive.' : response.status === 401 || response.status === 403
      ? 'Google Drive did not allow this request. Reconnect Drive and try again.'
      : `Google Drive request failed (${response.status}).`), { code, status: response.status });
  }
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

async function findOrCreateDriveFolder(accessToken: string, name: string, parentId?: string): Promise<string> {
  const escapedName = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const clauses = [`name='${escapedName}'`, `mimeType='${DRIVE_FOLDER_MIME}'`, 'trashed=false'];
  if (parentId) clauses.push(`'${parentId}' in parents`);
  const query = encodeURIComponent(clauses.join(' and '));
  const result = await googleDriveRequest(accessToken,
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&pageSize=100&fields=files(id,name,mimeType)`
  );
  const existing = result.files?.[0];
  if (existing?.id) return existing.id;
  const folder = await googleDriveRequest(accessToken, 'https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: DRIVE_FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) })
  });
  if (!folder?.id) throw new Error(`Could not create the ${name} folder in Google Drive.`);
  return folder.id;
}

async function uploadDriveJson(accessToken: string, fileName: string, folderId: string, contents: string, fileId?: string): Promise<any> {
  if (fileId) {
    try {
      return await googleDriveRequest(accessToken,
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,webViewLink`,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: contents }
      );
    } catch (error: any) {
      if (!String(error?.message || '').includes('(404)')) throw error;
    }
  }
  const boundary = `nexora_${randomBytes(12).toString('hex')}`;
  const metadata = JSON.stringify({ name: fileName, mimeType: 'application/json', parents: [folderId] });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${contents}\r\n--${boundary}--`;
  return googleDriveRequest(accessToken,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }
  );
}

async function recordDriveBackup(userId: string, backupKey: string, file: any, hash: string): Promise<void> {
  await driveDb('drive_files?on_conflict=user_id,backup_key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      user_id: userId, backup_key: backupKey, drive_file_id: file.id, file_name: file.name,
      file_type: 'application/json', module_type: `backup:${backupKey}`, content_hash: hash,
      last_synced_at: new Date().toISOString(), updated_at: new Date().toISOString()
    })
  });
}

app.get('/api/drive/status', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (!driveReady()) return res.json({ configured: false, connected: false, reason: 'Drive server settings are incomplete.' });
    const connection = await driveConnection(user.id);
    res.json({ configured: true, connected: Boolean(connection?.connected && connection?.encrypted_refresh_token), email: connection?.google_email || undefined, connectedAt: connection?.updated_at });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not check Drive status.' }); }
});

app.post('/api/drive/authorize', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (!driveReady()) return res.status(503).json({ error: 'Google Drive is not configured on this server yet. Follow the Drive setup guide.' });
    const state = randomBytes(32).toString('hex');
    await driveDb('drive_oauth_states?on_conflict=nonce', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ nonce: state, user_id: user.id, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() })
    });
    await driveDb(`drive_oauth_states?expires_at=lt.${encodeURIComponent(new Date().toISOString())}`, { method: 'DELETE' });
    const params = new URLSearchParams({
      client_id: driveGoogleClientId,
      redirect_uri: driveRedirectUri,
      response_type: 'code',
      scope: 'openid email profile https://www.googleapis.com/auth/drive.file',
      access_type: 'offline',
      include_granted_scopes: 'true',
      prompt: 'consent',
      state
    });
    res.json({ authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not begin Google Drive authorization.' }); }
});

app.get('/api/drive/oauth/callback', async (req: Request, res: Response) => {
  const state = String(req.query.state || '');
  let stateEntry: any;
  try {
    const rows = await driveDb(`drive_oauth_states?nonce=eq.${encodeURIComponent(state)}&select=user_id,expires_at`, {
      method: 'DELETE', headers: { Prefer: 'return=representation' }
    });
    stateEntry = rows?.[0];
  } catch (error: any) {
    console.error('Could not validate Drive OAuth state:', error?.message);
    return res.redirect(`${driveAppUrl}/?drive_error=setup`);
  }
  if (!stateEntry || new Date(stateEntry.expires_at).getTime() < Date.now()) return res.redirect(`${driveAppUrl}/?drive_error=expired`);
  if (req.query.error || !req.query.code) return res.redirect(`${driveAppUrl}/?drive_error=denied`);
  if (!driveReady()) return res.redirect(`${driveAppUrl}/?drive_error=setup`);
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(req.query.code), client_id: driveGoogleClientId,
        client_secret: driveGoogleClientSecret, redirect_uri: driveRedirectUri,
        grant_type: 'authorization_code'
      })
    });
    const tokens: any = await response.json().catch(() => ({}));
    if (!response.ok || !tokens.access_token) throw new Error('Google did not return an access token.');
    let email = '';
    try {
      const info = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      if (info.ok) email = (await info.json() as any).email || '';
    } catch {}
    const previous = await driveConnection(stateEntry.user_id);
    const refreshToken = tokens.refresh_token || (previous?.encrypted_refresh_token ? decryptDriveToken(previous.encrypted_refresh_token) : '');
    if (!refreshToken) throw new Error('Google did not provide offline Drive access. Reconnect and approve Drive access.');
    await driveDb('drive_connections?on_conflict=user_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: stateEntry.user_id,
        google_email: email || previous?.google_email || null,
        encrypted_refresh_token: encryptDriveToken(refreshToken),
        connected: true,
        updated_at: new Date().toISOString()
      })
    });
    try {
      const rootFolder = await findOrCreateDriveFolder(tokens.access_token, 'NEXORA');
      for (const name of ['Notes','Flashcards','Exams','Cheat Sheets','Study Guides','Documents','Study Packs','Coding','Exports','Backups']) {
        await findOrCreateDriveFolder(tokens.access_token, name, rootFolder);
      }
    } catch (folderError: any) { console.warn('Drive connected; folder setup will be completed on first save:', folderError?.message || 'Drive folder setup failed'); }
    res.redirect(`${driveAppUrl}/?drive_connected=1`);
  } catch (error: any) {
    console.error('Google Drive OAuth callback failed:', error?.message);
    res.redirect(`${driveAppUrl}/?drive_error=connect`);
  }
});

app.post('/api/drive/disconnect', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (!driveReady()) return res.status(503).json({ error: 'Drive backup is not configured.' });
    const connection = await driveConnection(user.id);
    if (connection?.encrypted_refresh_token) {
      const token = decryptDriveToken(connection.encrypted_refresh_token);
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).catch(() => {});
    }
    await driveDb(`drive_connections?user_id=eq.${encodeURIComponent(user.id)}`, {
      method: 'PATCH', body: JSON.stringify({ connected: false, encrypted_refresh_token: null, updated_at: new Date().toISOString() })
    });
    res.json({ disconnected: true });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not disconnect Google Drive.' }); }
});

app.post('/api/drive/backup', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (!driveReady()) return res.status(503).json({ error: 'Drive backup is not configured.' });
    if (!driveRateAllowed(user.id)) return res.status(429).json({ error: 'Too many backup requests. Please wait a minute.' });
    const snapshot = req.body?.snapshot;
    if (!snapshot || snapshot.schemaVersion !== 1) return res.status(400).json({ error: 'Unsupported backup data.' });
    const sections: Record<string, { folder: string; payload: Record<string, any> }> = {
      flashcards: { folder: 'Flashcards', payload: { flashcards: snapshot.flashcards || [] } },
      notes: { folder: 'Notes', payload: { notes: snapshot.notes || [] } },
      'learning-progress': { folder: 'Learning Progress', payload: {
        courses: snapshot.courses || [], studySessions: snapshot.studySessions || [], exams: snapshot.exams || [],
        roadmap: snapshot.roadmap || null, routine: snapshot.routine || null,
        personalExams: snapshot.personalExams || [], studyBlocks: snapshot.studyBlocks || []
      } },
      'question-bank': { folder: 'Question Bank', payload: {
        questionBookmarks: snapshot.questionBookmarks || [], questionRecents: snapshot.questionRecents || [],
        academicProfile: snapshot.academicProfile || null, solvedPapers: snapshot.solvedPapers || []
      } },
      'document-library': { folder: 'Document Library', payload: { documents: snapshot.documents || [] } }
    };
    const accessToken = await driveAccessToken(user.id);
    const rootId = await findOrCreateDriveFolder(accessToken, 'NEXORA');
    const backupsId = await findOrCreateDriveFolder(accessToken, 'Study Backups', rootId);
    const tracked = await driveDb(`drive_files?user_id=eq.${encodeURIComponent(user.id)}&backup_key=not.is.null&select=backup_key,drive_file_id,content_hash`);
    const byKey = new Map((tracked || []).map((row: any) => [row.backup_key, row]));
    const updated: string[] = [];
    const unchanged: string[] = [];
    const backedUpAt = new Date().toISOString();

    for (const key of DRIVE_BACKUP_KEYS) {
      const section = sections[key];
      const serializedData = JSON.stringify(section.payload);
      if (Buffer.byteLength(serializedData, 'utf8') > DRIVE_MAX_MODULE_BYTES) {
        return res.status(413).json({ error: `Your ${section.folder} backup is too large. Remove large items and try again.` });
      }
      const hash = createHash('sha256').update(serializedData).digest('hex');
      const prior: any = byKey.get(key);
      if (prior?.content_hash === hash && prior?.drive_file_id) { unchanged.push(key); continue; }
      const folderId = await findOrCreateDriveFolder(accessToken, section.folder, backupsId);
      const content = JSON.stringify({ schemaVersion: 1, backedUpAt, ...section.payload }, null, 2);
      const file = await uploadDriveJson(accessToken, 'latest.json', folderId, content, prior?.drive_file_id);
      if (!file?.id) throw new Error(`Could not save the ${section.folder} backup.`);
      await recordDriveBackup(user.id, key, file, hash);
      updated.push(key);
    }
    res.json({ updated, unchanged, backedUpAt });
  } catch (error: any) {
    console.error('Google Drive backup failed:', error?.message);
    res.status(500).json({ error: error?.message || 'Google Drive backup failed.' });
  }
});

app.get('/api/drive/restore', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (!driveReady()) return res.status(503).json({ error: 'Drive backup is not configured.' });
    if (!driveRateAllowed(user.id)) return res.status(429).json({ error: 'Too many Drive requests. Please wait a minute.' });
    const accessToken = await driveAccessToken(user.id);
    const rows = await driveDb(`drive_files?user_id=eq.${encodeURIComponent(user.id)}&backup_key=in.(${DRIVE_BACKUP_KEYS.join(',')})&select=backup_key,drive_file_id`);
    if (!rows?.length) return res.status(404).json({ error: 'No NEXORA backup was found in this Google Drive.' });
    const snapshot: Record<string, any> = { schemaVersion: 1 };
    let backedUpAt: string | undefined;
    for (const row of rows) {
      const backup: any = await googleDriveRequest(accessToken,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?alt=media`
      );
      if (backup?.schemaVersion !== 1) continue;
      backedUpAt = backup.backedUpAt || backedUpAt;
      Object.assign(snapshot, backup);
    }
    delete snapshot.schemaVersion;
    delete snapshot.backedUpAt;
    res.json({ snapshot: { schemaVersion: 1, ...snapshot }, backedUpAt });
  } catch (error: any) {
    console.error('Google Drive restore failed:', error?.message);
    res.status(500).json({ error: error?.message || 'Google Drive restore failed.' });
  }
});

// Drive-first generated study materials. Supabase stores searchable metadata and
// upload state only; the content is sent directly to the user's private Drive.
const STUDY_MATERIAL_CATEGORIES = new Set(['Notes','Flashcards','Exams','Cheat Sheets','Study Guides','Documents','Study Packs','Coding','Exports']);
const STUDY_LIBRARY_MAX_BYTES = 20 * 1024 * 1024;

async function saveStudyMaterialToDrive(userId: string, material: any, content: string): Promise<any> {
  const accessToken = await driveAccessToken(userId);
  const bytes = Buffer.byteLength(content, 'utf8');
  const existingJob = (await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(userId)}&material_id=eq.${encodeURIComponent(material.id)}&select=session_url_encrypted,attempts&limit=1`))?.[0];
  if (!existingJob?.session_url_encrypted) {
    const quota = await googleDriveRequest(accessToken, 'https://www.googleapis.com/drive/v3/about?fields=storageQuota(limit,usage)');
    const limit = Number(quota?.storageQuota?.limit || 0); const usage = Number(quota?.storageQuota?.usage || 0);
    if (limit > 0 && limit - usage < bytes) throw Object.assign(new Error('Your Google Drive storage is full. NEXORA could not save this material to your Drive.'), { code: 'storageQuotaExceeded' });
  }
  const root = await findOrCreateDriveFolder(accessToken, 'NEXORA');
  const folder = await findOrCreateDriveFolder(accessToken, material.category, root);
  let sessionUrl = existingJob?.session_url_encrypted ? decryptDriveToken(existingJob.session_url_encrypted) : '';
  if (!sessionUrl) {
    const uploadUrl = material.drive_file_id
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(material.drive_file_id)}?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,md5Checksum`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,md5Checksum,appProperties';
    const response = await fetch(uploadUrl, {
      method: material.drive_file_id ? 'PATCH' : 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': material.mime_type, 'X-Upload-Content-Length': String(bytes) },
      body: JSON.stringify({ name: material.file_name, mimeType: material.mime_type, ...(!material.drive_file_id ? { parents: [folder], appProperties: { nexoraMaterialId: material.id, nexoraUserId: userId } } : {}) })
    });
    if (!response.ok) {
      const payload = await response.text(); let code = 'driveRequestFailed';
      if (/storageQuotaExceeded/i.test(payload)) code = 'storageQuotaExceeded';
      else if (/rateLimitExceeded|userRateLimitExceeded/i.test(payload)) code = 'rateLimitExceeded';
      throw Object.assign(new Error(code === 'storageQuotaExceeded' ? 'Your Google Drive storage is full. NEXORA could not save this material to your Drive.' : `Could not start Google Drive upload (${response.status}).`), { code, status: response.status });
    }
    sessionUrl = response.headers.get('location') || '';
    if (!sessionUrl) throw new Error('Google Drive did not return a resumable upload session.');
    await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(userId)}&material_id=eq.${encodeURIComponent(material.id)}`, {
      method: 'PATCH', body: JSON.stringify({ session_url_encrypted: encryptDriveToken(sessionUrl), status: 'uploading', attempts: (Number(existingJob?.attempts) || 0) + 1, updated_at: new Date().toISOString() })
    });
  }
  let offset = 0; let completedFile: any = null;
  const probe = await fetch(sessionUrl, { method: 'PUT', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Range': `bytes */${bytes}` } });
  if (probe.status === 200 || probe.status === 201) completedFile = await probe.json().catch(() => null);
  else if (probe.status === 308) { const range = probe.headers.get('range'); offset = range ? Number(range.match(/-(\d+)$/)?.[1] || -1) + 1 : 0; }
  else if (probe.status !== 404 && probe.status !== 410) {
    const text = await probe.text().catch(() => '');
    const code = /storageQuotaExceeded/i.test(text) ? 'storageQuotaExceeded' : /rateLimitExceeded|userRateLimitExceeded/i.test(text) || probe.status === 429 ? 'rateLimitExceeded' : 'driveRequestFailed';
    throw Object.assign(new Error(code === 'storageQuotaExceeded' ? 'Your Google Drive storage is full. NEXORA could not save this material to your Drive.' : `Google Drive upload could not resume (${probe.status}).`), { code, status: probe.status });
  } else {
    sessionUrl = '';
  }
  if (!sessionUrl && !completedFile) {
    await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(userId)}&material_id=eq.${encodeURIComponent(material.id)}`, { method: 'PATCH', body: JSON.stringify({ session_url_encrypted: null, status: 'queued', updated_at: new Date().toISOString() }) });
    return saveStudyMaterialToDrive(userId, material, content);
  }
  const buffer = Buffer.from(content, 'utf8');
  while (!completedFile && offset < bytes) {
    const endExclusive = Math.min(offset + 8 * 1024 * 1024, bytes);
    const chunk = buffer.subarray(offset, endExclusive);
    const upload = await fetch(sessionUrl, { method: 'PUT', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Length': String(chunk.length), 'Content-Type': material.mime_type, 'Content-Range': `bytes ${offset}-${endExclusive - 1}/${bytes}` }, body: chunk });
    if (upload.status === 200 || upload.status === 201) completedFile = await upload.json().catch(() => null);
    else if (upload.status === 308) { const range = upload.headers.get('range'); const confirmed = range ? Number(range.match(/-(\d+)$/)?.[1] || -1) + 1 : 0; if (confirmed <= offset) throw Object.assign(new Error('Google Drive did not confirm upload progress. Retry saving this material.'), { code: 'uploadInterrupted' }); offset = confirmed; await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(userId)}&material_id=eq.${encodeURIComponent(material.id)}`, { method: 'PATCH', body: JSON.stringify({ locked_until: new Date(Date.now() + 10 * 60_000).toISOString(), updated_at: new Date().toISOString() }) }); }
    else { const text = await upload.text().catch(() => ''); const code = /storageQuotaExceeded/i.test(text) ? 'storageQuotaExceeded' : /rateLimitExceeded|userRateLimitExceeded/i.test(text) || upload.status === 429 ? 'rateLimitExceeded' : 'driveRequestFailed'; throw Object.assign(new Error(code === 'storageQuotaExceeded' ? 'Your Google Drive storage is full. NEXORA could not save this material to your Drive.' : `Google Drive upload failed (${upload.status}).`), { code, status: upload.status }); }
  }
  if (!completedFile?.id) throw new Error('Google Drive did not confirm the saved file.');
  const verify: any = await googleDriveRequest(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(completedFile.id)}?fields=id,name,mimeType,size,webViewLink,md5Checksum`);
  if (!verify?.id || Number(verify.size) !== bytes || verify.mimeType !== material.mime_type) throw new Error('The uploaded file could not be verified. Retry saving this material.');
  return verify;
}

app.get('/api/study-materials', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req); if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30)); const offset = Math.max(0, Number(req.query.offset) || 0);
    const params = new URLSearchParams({ user_id: `eq.${user.id}`, select: 'id,title,subject,category,description,mime_type,file_name,drive_file_id,drive_web_view_link,content_size,status,last_error,created_at,updated_at', order: 'created_at.desc', limit: String(limit + 1), offset: String(offset) });
    if (typeof req.query.category === 'string' && STUDY_MATERIAL_CATEGORIES.has(req.query.category)) params.set('category', `eq.${req.query.category}`);
    if (typeof req.query.q === 'string' && req.query.q.trim()) params.set('or', `(title.ilike.*${req.query.q.trim().replace(/[,*()]/g,'')}*,subject.ilike.*${req.query.q.trim().replace(/[,*()]/g,'')}*)`);
    const rows = await driveDb(`study_materials?${params}`); const hasMore = rows.length > limit;
    res.json({ materials: rows.slice(0, limit), nextOffset: hasMore ? offset + limit : null });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not load Study Library.' }); }
});

app.post('/api/study-materials', async (req: Request, res: Response) => {
  let user: any; let materialRow: any;
  try {
    user = await verifiedDriveUser(req); if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (!driveReady()) return res.status(503).json({ error: 'Google Drive saving is not configured on this server.' });
    if (!driveRateAllowed(user.id)) return res.status(429).json({ error: 'Too many Drive saves in a short time. Please wait a moment and retry.', code: 'rateLimitExceeded' });
    const { idempotencyKey, title, subject, category, description, fileName, mimeType, content } = req.body || {};
    if (!/^[\w-]{8,100}$/.test(idempotencyKey || '') || typeof content !== 'string' || !title?.trim() || !STUDY_MATERIAL_CATEGORIES.has(category) || typeof fileName !== 'string' || typeof mimeType !== 'string') return res.status(400).json({ error: 'Study material details are invalid.' });
    const bytes = Buffer.byteLength(content, 'utf8'); if (!bytes || bytes > STUDY_LIBRARY_MAX_BYTES) return res.status(413).json({ error: 'This study material is empty or exceeds the 20 MB save limit. Download it to keep a copy.' });
    const contentHash = createHash('sha256').update(content, 'utf8').digest('hex');
    materialRow = (await driveDb(`study_materials?user_id=eq.${encodeURIComponent(user.id)}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=*&limit=1`))?.[0];
    if (materialRow?.status === 'saved' && materialRow.content_hash === contentHash) return res.json({ material: materialRow });
    if (!materialRow) {
      try {
        const rows = await driveDb('study_materials', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id: randomUUID(), user_id: user.id, idempotency_key: idempotencyKey, title: String(title).slice(0,240), subject: typeof subject === 'string' ? subject.slice(0,120) : null, category, description: typeof description === 'string' ? description.slice(0,240) : '', mime_type: mimeType.slice(0,100), file_name: fileName.slice(0,240), content_size: bytes, status: 'queued' }) });
        materialRow = rows?.[0];
      } catch {
        // Another request may have claimed this idempotency key first.
        materialRow = (await driveDb(`study_materials?user_id=eq.${encodeURIComponent(user.id)}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=*&limit=1`))?.[0];
        if (!materialRow) throw new Error('Could not create the Study Library record. Apply the Study Library database migration.');
      }
    }
    if (!materialRow) throw new Error('Could not create the Study Library record. Apply the Study Library database migration.');
    if (materialRow.history_only_requested && req.body?.allowHistoryRetry !== true) return res.status(409).json({ error: 'History saved only. The full material was not saved to Google Drive.', code: 'historyOnly' });
    await driveDb('study_storage_jobs?on_conflict=user_id,material_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: user.id, material_id: materialRow.id, status: 'queued', updated_at: new Date().toISOString() }) });
    if (materialRow.content_hash !== contentHash) await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(user.id)}&material_id=eq.${encodeURIComponent(materialRow.id)}`, { method: 'PATCH', body: JSON.stringify({ session_url_encrypted: null, status: 'queued', updated_at: new Date().toISOString() }) });
    const claimed = await driveDb('rpc/claim_study_storage_job', { method: 'POST', body: JSON.stringify({ p_user_id: user.id, p_material_id: materialRow.id }) });
    if (!claimed) throw Object.assign(new Error('A save for this material is already in progress. Wait briefly and check the Study Library.'), { code: 'uploadInProgress', status: 409 });
    await driveDb(`study_materials?id=eq.${encodeURIComponent(materialRow.id)}&user_id=eq.${encodeURIComponent(user.id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'uploading', history_only_requested: false, last_error: null, content_size: bytes, updated_at: new Date().toISOString() }) });
    const file = await saveStudyMaterialToDrive(user.id, { ...materialRow, mime_type: mimeType, file_name: fileName, category }, content);
    const saved = { status: 'saved', drive_file_id: file.id, drive_web_view_link: file.webViewLink || null, content_size: bytes, content_hash: contentHash, last_error: null, updated_at: new Date().toISOString() };
    await driveDb(`study_materials?id=eq.${encodeURIComponent(materialRow.id)}&user_id=eq.${encodeURIComponent(user.id)}`, { method: 'PATCH', body: JSON.stringify(saved) });
    await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(user.id)}&material_id=eq.${encodeURIComponent(materialRow.id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'saved', session_url_encrypted: null, locked_until: null, last_error: null, updated_at: new Date().toISOString() }) });
    res.json({ material: { ...materialRow, ...saved } });
  } catch (error: any) {
    if (materialRow?.id && user?.id) {
      const status = error?.code === 'storageQuotaExceeded' ? 'failed' : 'failed';
      await driveDb(`study_materials?id=eq.${encodeURIComponent(materialRow.id)}&user_id=eq.${encodeURIComponent(user.id)}`, { method: 'PATCH', body: JSON.stringify({ status, last_error: String(error?.message || 'Drive upload failed.').slice(0,500), updated_at: new Date().toISOString() }) }).catch(() => {});
      if (error?.code !== 'uploadInProgress') await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(user.id)}&material_id=eq.${encodeURIComponent(materialRow.id)}`, { method: 'PATCH', body: JSON.stringify({ status, locked_until: null, last_error: String(error?.message || 'Drive upload failed.').slice(0,500), updated_at: new Date().toISOString() }) }).catch(() => {});
    }
    const status = error?.status || (error?.code === 'storageQuotaExceeded' ? 507 : 500);
    res.status(status).json({ error: error?.message || 'Could not save material to Google Drive.', code: error?.code || 'driveRequestFailed' });
  }
});

app.post('/api/study-materials/:id/history-only', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req); if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    const description = typeof req.body?.description === 'string' ? req.body.description.slice(0,240) : '';
    const recordId = String(req.params.id);
    let rows = await driveDb(`study_materials?id=eq.${encodeURIComponent(recordId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,idempotency_key,title,subject,category,description,mime_type,file_name,drive_file_id,content_size,status,created_at,updated_at&limit=1`);
    if (!rows?.[0]) rows = await driveDb(`study_materials?idempotency_key=eq.${encodeURIComponent(recordId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,idempotency_key,title,subject,category,description,mime_type,file_name,drive_file_id,content_size,status,created_at,updated_at&limit=1`);
    if (!rows?.[0]) return res.status(404).json({ error: 'Study material record was not found.' });
    if (rows[0].drive_file_id) {
      const existing = rows[0];
      await driveDb(`study_materials?id=eq.${encodeURIComponent(existing.id)}&user_id=eq.${encodeURIComponent(user.id)}`, { method: 'PATCH', body: JSON.stringify({ history_only_requested: true, last_error: 'A history-only save was requested for the latest version.', updated_at: new Date().toISOString() }) });
      rows = await driveDb('study_materials?on_conflict=user_id,idempotency_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ id: randomUUID(), user_id: user.id, idempotency_key: `${existing.idempotency_key}_history`, title: existing.title, subject: existing.subject, category: existing.category, description, mime_type: existing.mime_type, file_name: existing.file_name, status: 'history_only', content_size: null, drive_file_id: null, drive_web_view_link: null, last_error: null, updated_at: new Date().toISOString() }) });
    } else {
      rows = await driveDb(`study_materials?id=eq.${encodeURIComponent(rows[0].id)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,title,subject,category,description,mime_type,file_name,drive_file_id,content_size,status,created_at,updated_at`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ description, status: 'history_only', history_only_requested: true, drive_file_id: null, drive_web_view_link: null, content_size: null, last_error: null, updated_at: new Date().toISOString() }) });
    }
    if (!rows?.[0]) return res.status(404).json({ error: 'Study material record was not found.' });
    await driveDb(`study_storage_jobs?user_id=eq.${encodeURIComponent(user.id)}&material_id=eq.${encodeURIComponent(rows[0].id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'history_only', session_url_encrypted: null, locked_until: null, updated_at: new Date().toISOString() }) });
    res.json({ material: rows[0] });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not save history entry.' }); }
});

app.get('/api/study-materials/:id/content', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req); if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    const row = (await driveDb(`study_materials?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&select=id,title,subject,category,description,mime_type,file_name,drive_file_id,drive_web_view_link,content_size,status,last_error,created_at,updated_at&limit=1`))?.[0];
    if (!row || !row.drive_file_id || !['saved','failed'].includes(row.status)) return res.status(404).json({ error: row?.status === 'history_only' ? 'History only. The full material was not saved to Google Drive.' : 'Saved Drive file was not found.' });
    const token = await driveAccessToken(user.id); const file = await googleDriveRequest(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?alt=media`);
    res.json({ material: row, content: typeof file === 'string' ? file : JSON.stringify(file) });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not open saved material.' }); }
});

app.put('/api/study-materials/:id/content', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req); if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    if (typeof req.body?.content !== 'string') return res.status(400).json({ error: 'Provide the updated material content.' });
    const rows = await driveDb(`study_materials?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&select=id,title,subject,category,description,mime_type,file_name,drive_file_id,status,created_at,updated_at&limit=1`);
    const row = rows?.[0]; if (!row || row.status !== 'saved' || !row.drive_file_id) return res.status(409).json({ error: 'Only a full material saved to Google Drive can be edited.' });
    const bytes = Buffer.byteLength(req.body.content, 'utf8'); if (!bytes || bytes > STUDY_LIBRARY_MAX_BYTES) return res.status(413).json({ error: 'This material is empty or exceeds the 20 MB save limit.' });
    const token = await driveAccessToken(user.id);
    const file = await googleDriveRequest(token, `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?uploadType=media&fields=id,name,mimeType,size,webViewLink`, { method: 'PATCH', headers: { 'Content-Type': row.mime_type }, body: req.body.content });
    const verified: any = await googleDriveRequest(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?fields=id,name,mimeType,size,webViewLink`);
    if (!verified?.id || Number(verified.size) !== bytes) throw new Error('Google Drive did not verify the updated file.');
    const hash = createHash('sha256').update(req.body.content, 'utf8').digest('hex');
    const updated = await driveDb(`study_materials?id=eq.${encodeURIComponent(row.id)}&user_id=eq.${encodeURIComponent(user.id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ content_size: bytes, content_hash: hash, drive_web_view_link: verified.webViewLink || file?.webViewLink || null, updated_at: new Date().toISOString() }) });
    res.json({ material: updated?.[0] || { ...row, content_size: bytes, content_hash: hash } });
  } catch (error: any) { res.status(error?.status || 500).json({ error: error?.message || 'Could not update material in Google Drive.', code: error?.code || 'driveRequestFailed' }); }
});

app.delete('/api/study-materials/:id', async (req: Request, res: Response) => {
  try {
    const user = await verifiedDriveUser(req); if (!user) return res.status(401).json({ error: 'Sign in to NEXORA first.' });
    const rows = await driveDb(`study_materials?id=eq.${encodeURIComponent(String(req.params.id))}&user_id=eq.${encodeURIComponent(user.id)}&select=id,drive_file_id,status&limit=1`); const row = rows?.[0];
    if (!row) return res.status(404).json({ error: 'Study material was not found.' });
    if (row.drive_file_id) { const token = await driveAccessToken(user.id); await googleDriveRequest(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}`, { method: 'DELETE' }); }
    await driveDb(`study_materials?id=eq.${encodeURIComponent(row.id)}&user_id=eq.${encodeURIComponent(user.id)}`, { method: 'DELETE' });
    res.json({ deleted: true });
  } catch (error: any) { res.status(500).json({ error: error?.message || 'Could not delete study material.' }); }
});

// ----------------------------------------------------

// VITE / STATIC MIDDLEWARE
// ----------------------------------------------------
app.post('/api/ai/coding-assist', async (req: Request, res: Response) => {
  const { action, language, source, question = '', academicContext } = req.body || {};
  const allowedActions = new Set(['explain', 'debug', 'optimize', 'teach', 'tests', 'complexity', 'hints']);
  if (!allowedActions.has(action) || !['c', 'cpp', 'python'].includes(language)
    || typeof source !== 'string' || !source.trim() || source.length > 40_000
    || typeof question !== 'string' || question.length > 4_000) {
    return res.status(400).json({ error: 'Choose a supported Coding Lab action and provide code under 40 KB.' });
  }
  const instructions: Record<string, string> = {
    explain: 'Explain the supplied code clearly, section by section. Identify important variables and control flow.',
    debug: 'Inspect the supplied code and optional diagnostics. Explain likely causes and suggest a minimal patch. Do not claim the patch compiled or ran.',
    optimize: 'Explain realistic performance improvements and their trade-offs. Do not change behavior silently.',
    teach: 'Teach the main language concepts used here with short examples tied to the code.',
    tests: 'Suggest concrete edge-case test inputs and expected outputs. Label every expected output as a reasoned prediction, not an executed result.',
    complexity: 'Analyze time and auxiliary-space complexity. State assumptions and point out input-dependent behavior.',
    hints: 'Give progressive learning hints only. Do not reveal a complete solution unless explicitly asked.'
  };
  try {
    const prompt = `You are NEXORA's coding mentor. The code has not necessarily been executed. Never say it compiled or passed unless the supplied execution record proves that. Be accurate about browser WASI limitations.\n\nACTION: ${instructions[action]}\nLANGUAGE: ${language}\nSTUDENT REQUEST / COMPILER DIAGNOSTICS: ${question || '(none supplied)'}\n\nSOURCE CODE:\n<source-code language=\"${language}\">\n${source}\n</source-code>`;
    const answer = await generateOpenRouterText(prompt);
    return res.json({ answer });
  } catch (error: any) {
    console.error('Coding Lab AI assistance failed:', error?.message || 'provider request failed');
    return res.status(503).json({ error: 'Coding help is temporarily unavailable. Check the AI provider status and try again.' });
  }
});

async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';

  // Do not let the SPA fallback turn missing API paths into a 200 index.html.
  app.use('/api', (_req: Request, res: Response) => res.status(404).json({ error: 'NEXORA API route not found.' }));

  if (isDev) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true }
    });
    app.use(vite.middlewares);
  } else {
    const distDirectory = path.join(__dirname, 'dist');
    app.use(express.static(distDirectory, { index: false }));
    app.get('*', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const html = await readFile(path.join(distDirectory, 'index.html'), 'utf8');
        const projectUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
        const publishableKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
        let browserConfig = '';
        try {
          const validProject = new URL(projectUrl).hostname === 'iwgbsvhjdbfixkkblkpj.supabase.co';
          const validKey = /^(sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]+)$/.test(publishableKey);
          if (validProject && validKey) {
            const json = JSON.stringify({ url: projectUrl, anonKey: publishableKey }).replace(/</g, '\\u003c');
            browserConfig = `<script>window.__NEXORA_SUPABASE_CONFIG__=${json};</script>`;
          }
        } catch { /* Invalid or missing server config stays unavailable to the browser. */ }
        res.type('html').send(html.replace('</head>', `${browserConfig}</head>`));
      } catch (error) {
        next(error);
      }
    });
  }

  app.listen(PORT, () => {
    console.log(`NEXORA Server running on port ${PORT} [Mode: ${isDev ? 'Development' : 'Production'}]`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
