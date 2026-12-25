export const CURRENT_EXTRACTION_VERSION = 2;

export interface ChunkInputPage {
  pageNumber: number;
  title?: string;
  text: string;
  normalizedText?: string;
  citationLabel?: string;
  tables?: unknown[];
  formulas?: unknown[];
  hasImages?: boolean;
  visualSummary?: string;
  extractionConfidence?: number;
  extractionStatus?: 'complete' | 'partial' | 'failed';
}

export interface StructuredChunkRecord {
  chunk_index: number;
  content: string;
  page_number: number;
  section_title: string | null;
  metadata: {
    document_id?: string;
    student_id?: string;
    conversation_id?: string;
    page_number: number;
    slide_number: number | null;
    section_title: string | null;
    chunk_index: number;
    source_type: string;
    extraction_version: number;
    citationLabel: string;
    extractionConfidence: number | null;
    extractionStatus: string;
    has_visuals: boolean;
    has_tables: boolean;
    has_equations: boolean;
  };
}

export interface RetrievalCandidate {
  docId: string;
  docTitle: string;
  sourceType: string;
  pageNumber: number;
  chunkIndex: number;
  sectionTitle?: string;
  citationLabel: string;
  content: string;
  metadata?: Record<string, any>;
}

export interface RankedPassage {
  docId: string;
  docTitle: string;
  pageNumber: number;
  citation: string;
  title?: string;
  text: string;
  score: number;
  sourceType?: string;
  hasVisuals?: boolean;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'when', 'where',
  'which', 'who', 'why', 'how', 'does', 'did', 'are', 'was', 'were', 'have',
  'has', 'had', 'can', 'could', 'would', 'should', 'about', 'into', 'than',
  'then', 'them', 'they', 'their', 'there', 'your', 'you', 'our', 'please',
  'explain', 'describe', 'tell', 'give', 'show', 'inside', 'about', 'from'
]);

export function stemWord(word: string): string {
  const lower = word.toLowerCase();
  if (lower.length <= 3) return lower;
  if (lower.endsWith('ies') && lower.length > 5) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith('ing') && lower.length > 6) return lower.slice(0, -3);
  if (lower.endsWith('ed') && lower.length > 5) return lower.slice(0, -2);
  if (lower.endsWith('es') && lower.length > 5) return lower.slice(0, -2);
  if (lower.endsWith('s') && lower.length > 4) return lower.slice(0, -1);
  return lower;
}

export function tokenizeForSearch(text: string): string[] {
  const raw = text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{2,}/gu) || [];
  return raw.map(stemWord).filter((token) => !STOP_WORDS.has(token));
}

function characterTrigrams(text: string): Set<string> {
  const clean = text.toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim();
  const grams = new Set<string>();
  for (let i = 0; i <= clean.length - 3; i++) {
    grams.add(clean.slice(i, i + 3));
  }
  return grams;
}

function trigramSimilarity(a: Set<string>, bText: string): number {
  if (!a.size || !bText) return 0;
  const b = characterTrigrams(bText.slice(0, 1500));
  if (!b.size) return 0;
  let overlap = 0;
  for (const gram of a) {
    if (b.has(gram)) overlap++;
  }
  return overlap / Math.sqrt(a.size * b.size);
}

/**
 * Split document pages/slides into structure-preserving chunks.
 * Keeps headings, tables, equations, and visual interpretations together.
 */
export function splitDocumentIntoChunks(
  pages: ChunkInputPage[],
  options: {
    documentId?: string;
    studentId?: string;
    conversationId?: string;
    sourceType?: string;
    extractionVersion?: number;
    maxChunkChars?: number;
  } = {}
): StructuredChunkRecord[] {
  const sourceType = (options.sourceType || 'document').toLowerCase();
  const isSlides = sourceType === 'pptx' || sourceType === 'ppt';
  const maxChunkChars = Math.max(1200, options.maxChunkChars ?? 2800);
  const extractionVersion = options.extractionVersion ?? CURRENT_EXTRACTION_VERSION;
  const chunks: StructuredChunkRecord[] = [];

  for (const page of pages) {
    // Keep failed locations out of RAG so a watermark/error placeholder cannot
    // masquerade as grounded document evidence.
    if (page.extractionStatus === 'failed') continue;
    const pageNumber = Math.max(1, Number(page.pageNumber) || 1);
    const rawText = String(page.normalizedText || page.text || '').trim();
    const visualBlock = page.visualSummary?.trim()
      ? `\n\n[Visual & Diagram Content]\n${page.visualSummary.trim()}`
      : '';
    const fullText = `${rawText}${visualBlock && !rawText.includes(page.visualSummary!.trim()) ? visualBlock : ''}`.trim();
    if (!fullText) continue;

    const citationLabel = String(page.citationLabel || `${isSlides ? 'Slide' : 'Page'} ${pageNumber}`);
    const sectionTitle = typeof page.title === 'string' && page.title.trim() ? page.title.trim().slice(0, 300) : null;
    const hasVisuals = Boolean(page.hasImages || /\[Visual|Image-verified|AI visual description|Fig\.|Figure\s+\d|Diagram|Graph\b/i.test(fullText));
    const hasTables = Boolean((page.tables && page.tables.length > 0) || /\|[^\n]+\|\s*\n\s*\|?\s*:?-{2,}|Table\s+\d+:/i.test(fullText));
    const hasEquations = Boolean((page.formulas && page.formulas.length > 0) || /\$\$[\s\S]+?\$\$|\$[^$\n]+\$|[=∑∫√∂∆∇≤≥≠±∈∀∃]/u.test(fullText));

    // Split on logical blocks (blank lines, headings, visual markers, tables) without tearing tables/equations apart
    const blocks = fullText
      .split(/\n{2,}(?=#|\*\*|\[Visual|\[Image-verified|Table\s+\d+:|\|)|(?:\n\s*\n)+/)
      .map((b) => b.trim())
      .filter(Boolean);

    let current = '';
    let activeHeading = sectionTitle;

    const flush = () => {
      const trimmed = current.trim();
      if (!trimmed) return;
      const chunkIndex = chunks.length;
      chunks.push({
        chunk_index: chunkIndex,
        content: trimmed,
        page_number: pageNumber,
        section_title: activeHeading,
        metadata: {
          document_id: options.documentId,
          student_id: options.studentId,
          conversation_id: options.conversationId,
          page_number: pageNumber,
          slide_number: isSlides ? pageNumber : null,
          section_title: activeHeading,
          chunk_index: chunkIndex,
          source_type: sourceType,
          extraction_version: extractionVersion,
          citationLabel,
          extractionConfidence: page.extractionConfidence ?? null,
          extractionStatus: page.extractionStatus || 'complete',
          has_visuals: hasVisuals,
          has_tables: hasTables,
          has_equations: hasEquations
        }
      });
      current = '';
    };

    for (const block of blocks) {
      // Repeat Markdown table headers when a table spans retrieval chunks.
      // This keeps a retrieved row interpretable without its preceding chunk.
      const tableLines = block.split('\n');
      const separatorIndex = tableLines.findIndex((line, index) =>
        index > 0 && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line));
      if (block.length > maxChunkChars && separatorIndex > 0 &&
          tableLines.slice(separatorIndex + 1).every(line => /^\s*\|.*\|\s*$/.test(line) && line.length < maxChunkChars / 2)) {
        const header = tableLines.slice(0, separatorIndex + 1).join('\n');
        if (header.length < maxChunkChars / 2) {
          flush();
          current = header;
          for (const row of tableLines.slice(separatorIndex + 1)) {
            if (current.length + row.length + 1 > maxChunkChars) {
              flush();
              current = header;
            }
            current += '\n' + row;
          }
          flush();
          continue;
        }
      }
      const headingMatch = block.match(/^#{1,4}\s+(.+)$/);
      if (headingMatch && current.trim()) {
        flush();
        activeHeading = headingMatch[1].slice(0, 300);
      } else if (headingMatch && !activeHeading) {
        activeHeading = headingMatch[1].slice(0, 300);
      }

      if (block.length <= maxChunkChars) {
        if (current && current.length + block.length + 2 > maxChunkChars) {
          flush();
        }
        current += (current ? '\n\n' : '') + block;
      } else {
        // Large block: split cleanly by lines so tables/questions stay intact as much as possible
        const lines = block.split('\n');
        for (const line of lines) {
          if (line.length > maxChunkChars) {
            for (let offset = 0; offset < line.length; offset += maxChunkChars) {
              const slice = line.slice(offset, offset + maxChunkChars);
              if (current && current.length + slice.length + 1 > maxChunkChars) flush();
              current += (current ? '\n' : '') + slice;
            }
          } else {
            if (current && current.length + line.length + 1 > maxChunkChars) flush();
            current += (current ? '\n' : '') + line;
          }
        }
      }
    }
    flush();
  }

  return chunks;
}

function buildCitation(candidate: RetrievalCandidate): string {
  const label = candidate.metadata?.citationLabel || candidate.citationLabel || `Page ${candidate.pageNumber}`;
  const titlePart =
    candidate.sectionTitle &&
    candidate.sectionTitle !== label &&
    !new RegExp(`^${label}$`, 'i').test(candidate.sectionTitle)
      ? ` · ${candidate.sectionTitle}`
      : '';
  return `[Source: ${candidate.docTitle} | ${label}${titlePart}]`;
}

function toRankedPassage(candidate: RetrievalCandidate, score: number): RankedPassage {
  return {
    docId: candidate.docId,
    docTitle: candidate.docTitle,
    pageNumber: candidate.pageNumber,
    citation: buildCitation(candidate),
    title: candidate.sectionTitle,
    text: candidate.content,
    score,
    sourceType: candidate.sourceType,
    hasVisuals: Boolean(candidate.metadata?.has_visuals)
  };
}

function evenlySpaced<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  if (count <= 1) return [items[0]];
  const selected: T[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i * (items.length - 1)) / (count - 1));
    if (!seen.has(idx)) {
      seen.add(idx);
      selected.push(items[idx]);
    }
  }
  return selected;
}

export function isBroadDocumentQuery(query: string): boolean {
  // A specific figure, table or equation should use ranked retrieval even
  // when the question starts with "explain this".
  if (/\b(?:figure|fig|diagram|graph|chart|table|equation|formula|image|slide)\s*(?:#?\s*\d+)?\b/i.test(query) &&
      !/\b(?:all|entire|whole|complete|summari[sz]e|overview|everything)\b/i.test(query)) return false;
  return /\b(sum\s*up|summari[sz](?:e|ing|ation)?|overview|what(?:'s| is) (?:inside|in|on) (?:the |this )?(?:slides?|presentation|document|file|pdf|docx|notes?)|what(?:'s| is) this|explain (?:this|it|these|the)\s*(?:pdf|document|file|slides?|presentation|docx|image|notes?|paper|lecture)?|help me understand|(?:the )?(?:whole|entire|complete|full)\s*(?:chapter|document|file|pdf|presentation|paper|lecture)|all\s+(?:slides|pages|questions|topics|sections)|key\s*points|walk\s*through|solve\s+all|answer\s+all|complete\s+explanation|everything\s+in)\b/i.test(
    query
  );
}

/**
 * Hybrid retrieval across one or more documents:
 * - Supports explicit page/slide/first/last page requests
 * - Supports numbered problem/question requests
 * - Supports visual/diagram/figure/graph/table queries
 * - Supports broad overview/explain-PDF across beginning, middle, and end
 * - Combines BM25 keyword scoring + character-trigram semantic similarity + title boosts
 */
export function retrieveHybridPassages(
  candidates: RetrievalCandidate[],
  query: string,
  options: { maxPassages?: number; targetPage?: number } = {}
): RankedPassage[] {
  if (!candidates.length) return [];
  const maxPassages = Math.max(1, Math.min(30, options.maxPassages ?? 24));
  const cleanQuery = (query || '').trim();
  const docIds = Array.from(new Set(candidates.map((c) => c.docId)));

  // Group by docId preserving document order
  const byDoc = new Map<string, RetrievalCandidate[]>();
  for (const c of candidates) {
    const arr = byDoc.get(c.docId) || [];
    arr.push(c);
    byDoc.set(c.docId, arr);
  }
  for (const arr of byDoc.values()) {
    arr.sort((a, b) => a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex);
  }

  // 1. Explicit targetPage or page/slide number in query ("page 2", "slide 5", "first page", "last page")
  const explicitNumbers = new Set<number>();
  if (options.targetPage && Number.isFinite(options.targetPage)) {
    explicitNumbers.add(Math.max(1, Math.floor(options.targetPage)));
  }
  for (const match of cleanQuery.matchAll(/\b(?:page|slide|pg|p\.?)\s*#?\s*(\d+)\b/gi)) {
    const n = Number(match[1]);
    if (Number.isFinite(n) && n > 0) explicitNumbers.add(n);
  }
  const rangeMatch = cleanQuery.match(/\b(?:pages?|slides?)\s*(\d+)\s*[-–to]+\s*(\d+)\b/i);
  if (rangeMatch) {
    const start = Math.max(1, Number(rangeMatch[1]));
    const end = Math.min(start + 15, Number(rangeMatch[2]));
    for (let n = start; n <= end; n++) explicitNumbers.add(n);
  }
  const wantsFirst = /\b(first|1st|opening)\s+(?:page|slide)\b/i.test(cleanQuery);
  const wantsLast = /\b(last|final|ending)\s+(?:page|slide)\b/i.test(cleanQuery);

  if (explicitNumbers.size || wantsFirst || wantsLast) {
    const selected: RankedPassage[] = [];
    for (const arr of byDoc.values()) {
      const maxPage = Math.max(...arr.map((c) => c.pageNumber));
      const targets = new Set(explicitNumbers);
      if (wantsFirst) targets.add(1);
      if (wantsLast) targets.add(maxPage);
      const exact = arr.filter((c) => targets.has(c.pageNumber));
      for (const c of exact) selected.push(toRankedPassage(c, 12));
      // Add immediate neighbor page context if space permits
      if (exact.length && exact.length < 6) {
        const neighbors = arr.filter(
          (c) => !targets.has(c.pageNumber) && Array.from(targets).some((t) => Math.abs(c.pageNumber - t) === 1)
        );
        for (const n of neighbors.slice(0, 3)) selected.push(toRankedPassage(n, 3));
      }
    }
    if (selected.length) return selected.slice(0, maxPassages);
  }

  // 2. Numbered question/problem requests ("question 2", "q3", "problem 1a")
  const qMatch = cleanQuery.match(/\b(?:question|problem|q)\s*#?\s*(\d+)\s*([a-z])?\b/i);
  if (qMatch) {
    const qNum = qMatch[1];
    const qRegex = new RegExp(`(?:^|\\n|\\|\\s*)\\s*${qNum}\\s*[.)\\]|]`, 'm');
    const matched = candidates.filter((c) => qRegex.test(c.content));
    if (matched.length) {
      return matched.slice(0, maxPassages).map((c) => toRankedPassage(c, 10));
    }
  }

  // 3. Broad / complete document requests ("Explain this PDF", "Summarize", "What is in this document?")
  const queryTerms = tokenizeForSearch(cleanQuery);
  if (!cleanQuery || isBroadDocumentQuery(cleanQuery) || queryTerms.length === 0) {
    const perDocQuota = Math.max(2, Math.floor(maxPassages / Math.max(1, docIds.length)));
    const selected: RankedPassage[] = [];
    for (const docId of docIds) {
      const arr = byDoc.get(docId) || [];
      const chosen = arr.length <= perDocQuota ? arr : evenlySpaced(arr, perDocQuota);
      chosen.forEach((c, idx) => selected.push(toRankedPassage(c, chosen.length - idx)));
    }
    return selected.slice(0, maxPassages);
  }

  // 4. Visual / diagram / figure / graph / table intent boost
  const wantsVisual = /\b(diagram|figure|fig\.?|graph|chart|plot|triangle|circle|circuit|geometry|geometrical|flowchart|image|drawing|illustration|isomorphic|visual|picture|handwritten)\b/i.test(cleanQuery);
  const wantsTable = /\b(table|matrix|comparison|row|column|schedule|marks|rubric)\b/i.test(cleanQuery);
  const wantsFormula = /\b(formula|equation|identity|proof|prove|induction|theorem|derive|derivation|solve|calculate|integral|derivative)\b/i.test(cleanQuery);

  // 5. Hybrid BM25 + semantic character-trigram + structural signal scoring
  const tokenizedDocs = candidates.map((c) => tokenizeForSearch(`${c.sectionTitle || ''} ${c.content}`));
  const docFreq = new Map<string, number>();
  for (const term of new Set(queryTerms)) {
    docFreq.set(term, tokenizedDocs.filter((tokens) => tokens.includes(term)).length);
  }
  const avgLen = tokenizedDocs.reduce((sum, t) => sum + t.length, 0) / Math.max(1, tokenizedDocs.length);
  const queryTrigrams = characterTrigrams(cleanQuery);
  const lowerQuery = cleanQuery.toLowerCase();

  const scored = candidates.map((candidate, index) => {
    const tokens = tokenizedDocs[index];
    const lengthNorm = 0.75 + (0.25 * tokens.length) / Math.max(1, avgLen);
    let bm25 = 0;

    for (const term of new Set(queryTerms)) {
      const tf = tokens.filter((t) => t === term).length;
      if (!tf) continue;
      const df = docFreq.get(term) || 0;
      const idf = Math.log(1 + (candidates.length - df + 0.5) / (df + 0.5));
      bm25 += idf * ((tf * 2.2) / (tf + 1.2 * lengthNorm));
    }

    const titleLower = (candidate.sectionTitle || '').toLowerCase();
    const contentLower = candidate.content.toLowerCase();
    let titleBoost = 0;
    for (const term of queryTerms) {
      if (titleLower.includes(term)) titleBoost += 1.5;
    }

    const exactPhraseBonus = lowerQuery.length >= 6 && contentLower.includes(lowerQuery) ? 4 : 0;
    const semanticSim = trigramSimilarity(queryTrigrams, `${candidate.sectionTitle || ''} ${candidate.content}`) * 3.5;

    let structuralBoost = 0;
    if (wantsVisual && (candidate.metadata?.has_visuals || /visual|figure|fig\.|diagram|graph|isomorphic|triangle|circle|circuit/i.test(contentLower))) {
      structuralBoost += 2.5;
    }
    if (wantsTable && (candidate.metadata?.has_tables || /\|.+\|/.test(candidate.content))) {
      structuralBoost += 2.0;
    }
    if (wantsFormula && (candidate.metadata?.has_equations || /[=∑∫√≤≥\\]/.test(candidate.content))) {
      structuralBoost += 1.5;
    }

    const totalScore = bm25 + titleBoost + exactPhraseBonus + semanticSim + structuralBoost;
    return { candidate, index, bm25, totalScore };
  });

  // Require either keyword overlap or strong semantic/structural match
  const relevant = scored
    .filter((item) => item.bm25 > 0 || item.totalScore >= 1.6)
    .sort((a, b) => b.totalScore - a.totalScore || a.index - b.index);

  // If still empty for a short/ambiguous query against small attached docs, return evenly spaced passages rather than blocking
  if (!relevant.length) {
    const perDocQuota = Math.max(2, Math.floor(Math.min(maxPassages, 10) / Math.max(1, docIds.length)));
    const fallback: RankedPassage[] = [];
    for (const docId of docIds) {
      const arr = byDoc.get(docId) || [];
      for (const c of evenlySpaced(arr, perDocQuota)) {
        fallback.push(toRankedPassage(c, 0.5));
      }
    }
    return fallback.slice(0, maxPassages);
  }

  // Ensure multi-document representation when multiple files are attached
  const chosen: Array<{ candidate: RetrievalCandidate; score: number }> = [];
  const pickedKeys = new Set<string>();
  const keyOf = (c: RetrievalCandidate) => `${c.docId}:${c.pageNumber}:${c.chunkIndex}`;

  if (docIds.length > 1) {
    for (const docId of docIds) {
      const bestForDoc = relevant.find((item) => item.candidate.docId === docId);
      if (bestForDoc) {
        chosen.push({ candidate: bestForDoc.candidate, score: bestForDoc.totalScore });
        pickedKeys.add(keyOf(bestForDoc.candidate));
      }
    }
  }

  for (const item of relevant) {
    if (chosen.length >= maxPassages) break;
    const key = keyOf(item.candidate);
    if (pickedKeys.has(key)) continue;
    pickedKeys.add(key);
    chosen.push({ candidate: item.candidate, score: item.totalScore });
  }

  return chosen.map(({ candidate, score }) => toRankedPassage(candidate, Number(score.toFixed(3))));
}
