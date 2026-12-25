import {
  extractDocxSections,
  extractPdfPages,
  extractPptxSlides,
  extractXlsxSheets,
  stripBoilerplateForScanCheck,
  type EmbeddedImageAsset,
  type ExtractedDocumentPage
} from '../services/documentExtractors';
import { generateUnifiedChat } from './aiProviders';
import { parseDelimitedText } from '../services/delimitedText';
import { extractVisualEvidence } from './uvie/extraction';

async function localDocumentOcr(url: string): Promise<string | null> {
  try {
    const evidence = await extractVisualEvidence(url, 'notes');
    if (!evidence) return null;
    const lines = evidence.text.filter(line => line.confidence >= 0.55 && line.text.trim());
    const text = lines.map(line => line.text).join('\n').trim();
    return text.length >= 20 ? text : null;
  } catch { return null; }
}
import { CURRENT_EXTRACTION_VERSION, splitDocumentIntoChunks } from './ragRetrieval';
import { extractOpenDataLoaderPdf } from './openDataLoader';

export interface ExtractionValidationReport {
  totalPages: number;
  processedPages: number;
  failedPages: number[];
  emptyPages: number[];
  ocrStatus: 'not_needed' | 'complete' | 'partial' | 'failed';
  visualStatus: 'not_needed' | 'complete' | 'partial' | 'failed';
  tablesDetected: number;
  imagesDetected: number;
  chunkCount: number;
  extractedCharCount: number;
  warnings: string[];
  extractionVersion: number;
  overallStatus: 'complete' | 'partial' | 'failed';
}

export interface ParsedAcademicDocument {
  id: string;
  studentId?: string;
  name: string;
  size: number;
  type: string;
  pageCount: number;
  pages: Array<
    ExtractedDocumentPage & {
      visualSummary?: string;
    }
  >;
  extractedText: string;
  uploadedAt: string;
  parsedStructure: {
    headings: string[];
    slideCount?: number;
    tableCount: number;
    formulaCount: number;
    extractionStatus: 'complete' | 'partial' | 'failed';
    extractionNote: string;
    extractedCharCount: number;
    extractionVersion: number;
    report: ExtractionValidationReport;
  };
}

export function assessDocumentPageQuality(input: {
  text: string;
  visualSummary?: string;
  extractionConfidence?: number;
  hasVisualContent?: boolean;
}): NonNullable<ExtractedDocumentPage['extractionQuality']> {
  const text = String(input.text || '').normalize('NFKC');
  const visible = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(visible);
  const validChars = chars.filter((char) => char !== '\uFFFD' && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(char)).length;
  const lines = text.split(/\r?\n/).map((line) => line.trim().toLocaleLowerCase()).filter(Boolean);
  const uniqueLines = new Set(lines);
  const lineDiversity = lines.length ? uniqueLines.size / lines.length : 0;
  const watermarkPenalty = lines.length >= 3 ? clampQuality(1 - lineDiversity) : 0;
  const academicText = stripBoilerplateForScanCheck(text);
  const textCoverage = Math.min(1, academicText.length / 900);
  const characterValidity = chars.length ? validChars / chars.length : 0;
  const visualConfidence = input.visualSummary
    ? isMeaningfulVisualTranscript(input.visualSummary) ? 0.9 : 0.2
    : input.hasVisualContent ? 0.25 : clampQuality(input.extractionConfidence ?? 0.75);
  const warnings: string[] = [];
  if (chars.some((char) => char === '\uFFFD')) warnings.push('Replacement characters indicate possible text corruption.');
  if (watermarkPenalty >= 0.4) warnings.push('Repeated lines may indicate a watermark or duplicated extraction.');
  if (input.hasVisualContent && !input.visualSummary) warnings.push('Visual content was detected but has no grounded visual description.');
  const score = clampQuality(0.32 * textCoverage + 0.25 * characterValidity + 0.18 * lineDiversity + 0.25 * visualConfidence - 0.3 * watermarkPenalty);
  return { score, textCoverage, characterValidity, lineDiversity, visualConfidence, watermarkPenalty, warnings };
}

function clampQuality(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function asMarkedText(
  items: Array<{ pageNumber: number; title?: string; text: string }>,
  kind: 'Page' | 'Slide' | 'Sheet' | 'Rows' | 'Section' | 'Image'
): string {
  return items
    .map((page) => `[${kind} ${page.pageNumber}${page.title ? `: ${page.title.replace(/[\r\n\]]/g, ' ')}` : ''}]\n${page.text}`)
    .join('\n\n');
}

function imageMimeForExt(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(items.length, Math.max(1, Math.floor(concurrency)));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index], index);
    }
  }));
  return results;
}

/** Reject a visual transcript that amounts only to a short footer or watermark. */
export function isMeaningfulVisualTranscript(transcript: string): boolean {
  const meaningful = stripBoilerplateForScanCheck(transcript || '').replace(/\s+/g, ' ').trim();
  const words = meaningful.match(/[\p{L}\p{N}]+/gu) || [];
  return meaningful.length >= 120 && words.length >= 18;
}

function parseLabeledBlocks(transcript: string, kind: 'Page' | 'Slide' | 'Section'): Map<number, string> {
  const result = new Map<number, string>();
  const regex = new RegExp(`\\[${kind}\\s+(\\d+)(?:\\s*:[^\\]]*)?\\]\\s*([\\s\\S]*?)(?=\\n\\[${kind}\\s+\\d+|$)`, 'gi');
  for (const match of transcript.matchAll(regex)) {
    const num = Number(match[1]);
    const body = match[2]?.trim();
    if (Number.isFinite(num) && body) {
      result.set(num, result.has(num) ? `${result.get(num)}\n\n${body}` : body);
    }
  }
  return result;
}

async function analyzePdfPagesWithVision(
  buffer: Buffer,
  pages: Array<ExtractedDocumentPage & { visualSummary?: string }>,
  fileName: string,
  warnings: string[]
): Promise<{ ocrStatus: ExtractionValidationReport['ocrStatus']; visualStatus: ExtractionValidationReport['visualStatus'] }> {
  const flagged = pages.filter((p) => p.needsVisualReview || p.isLikelyScanned || p.hasImages);
  if (!flagged.length) return { ocrStatus: 'not_needed', visualStatus: 'not_needed' };

  const scannedTargets = flagged.filter((p) => p.isLikelyScanned);
  const maxVisualPages = Math.min(flagged.length, 20);
  const selectedPages = flagged.slice(0, maxVisualPages);
  if (flagged.length > maxVisualPages) {
    warnings.push(`Visual review covered ${maxVisualPages} of ${flagged.length} flagged pages due to per-upload processing bounds.`);
  }

  let screenshots: Array<{ pageNumber: number; data: Uint8Array }> = [];
  try {
    const parserModule: any = await import('pdf-parse');
    const parser = new parserModule.PDFParse({ data: buffer });
    try {
      const rendered = await parser.getScreenshot({
        partial: selectedPages.map((p) => p.pageNumber),
        desiredWidth: 1350,
        imageDataUrl: false
      });
      screenshots = (rendered.pages || []).map((p: any) => ({
        pageNumber: Number(p.pageNumber),
        data: p.data
      }));
    } finally {
      await parser.destroy?.();
    }
  } catch (err: any) {
    warnings.push(`Could not render PDF pages for visual inspection (${err?.message || 'renderer error'}).`);
    return {
      ocrStatus: scannedTargets.length ? 'failed' : 'not_needed',
      visualStatus: 'failed'
    };
  }

  if (!screenshots.length) {
    return {
      ocrStatus: scannedTargets.length ? 'failed' : 'not_needed',
      visualStatus: 'failed'
    };
  }

  let succeededPages = 0;
  let failedBatches = 0;
  const batches = Array.from({ length: Math.ceil(screenshots.length / 2) }, (_, index) => screenshots.slice(index * 2, index * 2 + 2));
  const outcomes = await mapWithConcurrency(batches, 2, async (batch) => {
    const pageNumsLabel = batch.map((b) => `Page ${b.pageNumber}`).join(', ');
    const promptText =
      `You are analyzing ${fileName} (${pageNumsLabel}).\n` +
      `For EACH page image, output a section starting with an exact marker line \`[Page N]\` using the page number.\n` +
      `Transcribe ALL visible text, headers, question numbers, mark allocations, footnotes, tables (as Markdown tables), and mathematical equations (in LaTeX $...$ / $$...$$) in exact reading order.\n` +
      `IMPORTANT FOR VISUAL ELEMENTS: If the page contains any geometrical figure, graph, coordinate plot, flowchart, circuit diagram, tree, or graph-theory vertices/edges (e.g. G and G'), describe the complete visual structure explicitly: node/vertex labels, edge connections, degree counts, axes, coordinates, angles, lengths, and arrows.\n` +
      `Do not solve the exam or invent missing symbols; mark genuinely illegible parts as [unclear: ...].\n\n` +
      batch
        .map((img) => {
          const existing = pages.find((p) => p.pageNumber === img.pageNumber);
          const clean = stripBoilerplateForScanCheck(existing?.text || '');
          return `[Page ${img.pageNumber}] Selectable text context: ${clean ? clean.slice(0, 1200) : '(none — scanned or image-only page)'}`;
        })
        .join('\n\n');

    const content: any[] = [{ type: 'text', text: promptText }];
    for (const img of batch) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${Buffer.from(img.data).toString('base64')}` }
      });
    }

    try {
      const response = await generateUnifiedChat({
        messages: [
          {
            role: 'system',
            content:
              'You are a high-precision academic OCR and visual diagram interpreter. Transcribe every word, symbol, table, and diagram accurately without fabricating unseen details.'
          },
          { role: 'user', content }
        ],
        visionRequired: true,
        timeoutMs: 20000,
        maxTokens: 8192,
        temperature: 0.1,
        reasoningEffort: 'low'
      });

      let blocks = parseLabeledBlocks(response.text, 'Page');
      // If single-page batch omitted the [Page N] header, assign the whole transcript to that page
      if (!blocks.size && batch.length === 1 && response.text.trim()) {
        blocks = new Map([[batch[0].pageNumber, response.text.trim()]]);
      }

      if (!blocks.size) return { failed: true, success: 0, warning: `Visual transcription for ${pageNumsLabel} returned unlabeled output.` };

      let success = 0;
      const batchWarnings: string[] = [];
      for (const [pageNum, transcript] of blocks.entries()) {
        const page = pages.find((p) => p.pageNumber === pageNum);
        if (!page) continue;
        const adequate = isMeaningfulVisualTranscript(transcript);
        if (adequate) success++;
        else batchWarnings.push(`Visual transcription for Page ${pageNum} was too sparse to confirm full page extraction.`);
        page.visualSummary = transcript;
        if (page.isLikelyScanned) {
          page.text = transcript;
          page.normalizedText = transcript;
          page.extractionStatus = adequate ? 'complete' : 'partial';
          page.extractionConfidence = adequate ? 0.88 : 0.3;
        } else {
          page.text = `${page.text}\n\n[Visual & Diagram Analysis]\n${transcript}`;
          page.normalizedText = page.text;
          page.extractionStatus = adequate ? 'complete' : 'partial';
          page.extractionConfidence = adequate ? Math.max(page.extractionConfidence || 0.8, 0.9) : Math.min(page.extractionConfidence || 0.5, 0.5);
        }
      }
      return { failed: false, success, warning: batchWarnings.join(' ') };
    } catch {
      let recovered = 0;
      for (const image of batch) {
        const text = await localDocumentOcr('data:image/png;base64,' + Buffer.from(image.data).toString('base64'));
        const page = pages.find(p => p.pageNumber === image.pageNumber);
        if (!text || !page || !page.isLikelyScanned) continue;
        page.text = text;
        page.normalizedText = text;
        page.extractionStatus = 'partial';
        page.visualSummary = '[Local OCR transcription; visual interpretation unverified]\n' + text;
        recovered++;
      }
      return { failed: true, success: 0,
        warning: `Vision unavailable for ${pageNumsLabel}; local OCR recovered ${recovered} scanned pages where readable. Figures and equations require review.` };
    }
  });
  for (const outcome of outcomes) {
    succeededPages += outcome.success;
    if (outcome.failed) failedBatches += 1;
    if (outcome.warning) warnings.push(outcome.warning);
  }

  for (const target of scannedTargets) {
    if (!target.visualSummary) {
      target.extractionStatus = 'failed';
      target.extractionConfidence = 0;
    }
  }

  const ocrStatus: ExtractionValidationReport['ocrStatus'] = !scannedTargets.length
    ? 'not_needed'
    : scannedTargets.every((p) => p.extractionStatus === 'complete' && Boolean(p.visualSummary))
      ? 'complete'
      : scannedTargets.some((p) => p.extractionStatus !== 'failed' && Boolean(p.visualSummary))
        ? 'partial'
        : 'failed';

  const visualStatus: ExtractionValidationReport['visualStatus'] =
    succeededPages === selectedPages.length && failedBatches === 0
      ? 'complete'
      : succeededPages > 0
        ? 'partial'
        : 'failed';

  return { ocrStatus, visualStatus };
}

async function analyzeEmbeddedAssetsWithVision(
  items: Array<{ number: number; kind: 'Slide' | 'Section'; images: EmbeddedImageAsset[]; page: ExtractedDocumentPage & { visualSummary?: string } }>,
  fileName: string,
  warnings: string[]
): Promise<ExtractionValidationReport['visualStatus']> {
  const withImages = items.filter((item) => item.images.some((img) => img.mimeType.startsWith('image/') && img.mimeType !== 'image/svg+xml'));
  if (!withImages.length) return 'not_needed';

  const flatAssets = withImages.flatMap((item) =>
    item.images
      .filter((img) => img.mimeType.startsWith('image/') && img.mimeType !== 'image/svg+xml')
      .map((img) => ({ number: item.number, kind: item.kind, img }))
  );

  const bounded = flatAssets.slice(0, 12);
  if (flatAssets.length > bounded.length) {
    warnings.push(`Visual analysis inspected ${bounded.length} of ${flatAssets.length} embedded images due to request limits.`);
  }

  let succeeded = 0;
  for (let offset = 0; offset < bounded.length; offset += 4) {
    const batch = bounded.slice(offset, offset + 4);
    const kind = batch[0].kind;
    const labels = batch.map((b) => `[${b.kind} ${b.number} | ${b.img.name}]`).join('; ');
    const content: any[] = [
      {
        type: 'text',
        text: `Analyze these embedded academic images from ${fileName}: ${labels}.\nFor each image, output a block starting with \`[${kind} N]\` on its own line. Transcribe all visible text, tables, and equations in LaTeX, and describe diagrams, charts (axes/values), flowcharts, or geometric figures clearly. Mark illegible parts as [unclear].`
      }
    ];
    for (const entry of batch) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:${entry.img.mimeType};base64,${entry.img.base64}` }
      });
    }

    try {
      const response = await generateUnifiedChat({
        messages: [
          {
            role: 'system',
            content: 'You are a careful academic diagram and figure interpreter. Report only visible evidence.'
          },
          { role: 'user', content }
        ],
        visionRequired: true,
        timeoutMs: 20000,
        maxTokens: 6000,
        temperature: 0.1,
        reasoningEffort: 'low'
      });

      const blocks = parseLabeledBlocks(response.text, kind);
      if (!blocks.size && batch.length === 1 && response.text.trim()) {
        blocks.set(batch[0].number, response.text.trim());
      }
      for (const [num, description] of blocks.entries()) {
        const target = items.find((i) => i.number === num);
        if (!target) continue;
        succeeded++;
        target.page.visualSummary = target.page.visualSummary
          ? `${target.page.visualSummary}\n\n${description}`
          : description;
        target.page.text = `${target.page.text}\n\n[Visual & Diagram Analysis]\n${description}`;
        target.page.normalizedText = target.page.text;
        target.page.extractionStatus = 'complete';
        target.page.extractionConfidence = 0.88;
      }
    } catch {
      for (const entry of batch) {
        const text = await localDocumentOcr(`data:${entry.img.mimeType};base64,${entry.img.base64}`);
        const target = items.find(item => item.number === entry.number);
        if (!text || !target) continue;
        target.page.text += '\n\n[Local image OCR; diagram interpretation unverified]\n' + text;
        target.page.normalizedText = target.page.text;
      }
      warnings.push('Embedded visual interpretation was unavailable. Readable local OCR was retained where possible.');
    }
  }

  return succeeded === 0 ? 'failed' : succeeded >= withImages.length ? 'complete' : 'partial';
}

export async function parseAcademicDocument(input: {
  fileName: string;
  fileType?: string;
  buffer: Buffer;
  studentId?: string;
  docId?: string;
}): Promise<ParsedAcademicDocument> {
  const { fileName, buffer, studentId } = input;
  const ext = (fileName.split('.').pop() || input.fileType || '').toLowerCase();
  const docId = input.docId || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const warnings: string[] = [];
  let pages: Array<ExtractedDocumentPage & { visualSummary?: string }> = [];
  let fullExtractedText = '';
  let ocrStatus: ExtractionValidationReport['ocrStatus'] = 'not_needed';
  let visualStatus: ExtractionValidationReport['visualStatus'] = 'not_needed';

  if (['txt', 'md', 'markdown'].includes(ext)) {
    const raw = buffer.toString('utf8').replace(/^\uFEFF/, '');
    fullExtractedText = raw;
    const paragraphs = raw.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let current = '';
    const sections: string[] = [];
    for (const para of paragraphs.length ? paragraphs : [raw]) {
      if (current && current.length + para.length > 3200) {
        sections.push(current.trim());
        current = '';
      }
      current += `${para}\n\n`;
    }
    if (current.trim()) sections.push(current.trim());
    pages = sections.map((text, idx) => ({
      pageNumber: idx + 1,
      citationLabel: `Section ${idx + 1}`,
      text,
      normalizedText: text,
      extractionStatus: 'complete',
      extractionConfidence: 1
    }));
  } else if (ext === 'csv') {
    const rows = parseDelimitedText(buffer.toString('utf8'));
    for (let offset = 0; offset < rows.length; offset += 80) {
      const first = offset + 1;
      const last = Math.min(rows.length, offset + 80);
      const cells = rows.slice(offset, offset + 80);
      const slice = cells.map((row, index) => 'Row ' + (first + index) + ': ' +
        row.map((cell, column) => 'Column ' + (column + 1) + ' = ' + JSON.stringify(cell)).join(' | ')).join('\n');
      pages.push({
        pageNumber: pages.length + 1,
        citationLabel: `Rows ${first}–${last}`,
        title: `CSV rows ${first}–${last}`,
        text: slice,
        normalizedText: slice,
        extractionStatus: 'complete',
        extractionConfidence: 1
      });
    }
    fullExtractedText = asMarkedText(pages, 'Rows');
  } else if (ext === 'xlsx') {
    pages = (await extractXlsxSheets(new Uint8Array(buffer))).map((p) => ({
      ...p,
      extractionStatus: 'complete',
      extractionConfidence: 0.98
    }));
    fullExtractedText = asMarkedText(pages, 'Sheet');
  } else if (ext === 'docx') {
    const sections = await extractDocxSections(new Uint8Array(buffer));
    pages = sections.map(({ images, ...rest }) => ({ ...rest }));
    const withAssets = sections.map((s, idx) => ({
      number: s.pageNumber,
      kind: 'Section' as const,
      images: s.images || [],
      page: pages[idx]
    }));
    if (withAssets.some((a) => a.images.length > 0)) {
      visualStatus = await analyzeEmbeddedAssetsWithVision(withAssets, fileName, warnings);
    } else if (sections.some((s) => s.hasImages)) {
      visualStatus = 'partial';
      warnings.push('Word drawing objects were detected without raster image payloads; verify figures against the original file.');
    }
    fullExtractedText = asMarkedText(pages, 'Section');
  } else if (ext === 'pptx') {
    const slides = await extractPptxSlides(new Uint8Array(buffer));
    pages = slides.map(({ images, ...rest }) => ({
      ...rest,
      extractionStatus: rest.text.includes('No selectable text') && !images.length ? 'failed' : rest.hasImages && images.length ? 'partial' : 'complete'
    }));
    const withAssets = slides.map((s, idx) => ({
      number: s.pageNumber,
      kind: 'Slide' as const,
      images: s.images || [],
      page: pages[idx]
    }));
    if (withAssets.some((a) => a.images.length > 0)) {
      visualStatus = await analyzeEmbeddedAssetsWithVision(withAssets, fileName, warnings);
    }
    fullExtractedText = asMarkedText(pages, 'Slide');
  } else if (ext === 'pdf') {
    pages = await extractPdfPages(new Uint8Array(buffer));
    if (process.env.OPEN_DATALOADER_ENABLED === 'true') {
      const weakPages = pages.filter((page) => {
        const quality = assessDocumentPageQuality({ text: page.text, extractionConfidence: page.extractionConfidence, hasVisualContent: page.hasImages });
        return quality.score < 0.38 || quality.watermarkPenalty >= 0.4 || (page.isLikelyScanned && stripBoilerplateForScanCheck(page.text).length < 120);
      }).slice(0, 20);
      if (weakPages.length && pages.length <= 120 && buffer.length <= 25 * 1024 * 1024) {
        try {
          const alternative = await extractOpenDataLoaderPdf(buffer, weakPages.map((page) => page.pageNumber));
          const improved: number[] = [];
          for (const candidate of alternative) {
            const index = pages.findIndex((page) => page.pageNumber === candidate.pageNumber);
            if (index < 0) continue;
            const native = pages[index];
            const nativeQuality = assessDocumentPageQuality({ text: native.text, extractionConfidence: native.extractionConfidence, hasVisualContent: native.hasImages });
            const alternativeQuality = assessDocumentPageQuality({ text: candidate.text, extractionConfidence: candidate.extractionConfidence, hasVisualContent: candidate.hasImages });
            const betterText = alternativeQuality.score > nativeQuality.score + 0.05;
            const addsStructure = Boolean((candidate.tables?.length || candidate.spatialElements?.length) && !native.spatialElements?.length);
            if (!betterText && !addsStructure) continue;
            pages[index] = {
              ...native,
              ...(betterText ? { text: candidate.text, normalizedText: candidate.text, extractionStatus: candidate.extractionStatus, extractionConfidence: undefined } : {}),
              tables: candidate.tables?.length ? [...(native.tables || []), ...candidate.tables] : native.tables,
              spatialElements: candidate.spatialElements,
              hasImages: Boolean(native.hasImages || candidate.hasImages),
              needsVisualReview: Boolean(native.needsVisualReview || candidate.hasImages)
            };
            improved.push(candidate.pageNumber);
          }
          if (improved.length) warnings.push(`OpenDataLoader spatial extraction added layout or reading-order evidence for pages ${improved.join(', ')}.`);
        } catch {
          warnings.push('OpenDataLoader spatial fallback was unavailable; native extraction and visual review remain in use.');
        }
      }
    }
    const visionResult = await analyzePdfPagesWithVision(buffer, pages, fileName, warnings);
    ocrStatus = visionResult.ocrStatus;
    visualStatus = visionResult.visualStatus;
    fullExtractedText = asMarkedText(pages, 'Page');
  } else if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    const mime = imageMimeForExt(ext);
    const b64 = buffer.toString('base64');
    const response = await generateUnifiedChat({
      messages: [
        {
          role: 'system',
          content:
            'You are an academic image OCR and visual analysis engine. Transcribe all printed or handwritten text, tables (as Markdown tables), and mathematical equations (in LaTeX). For diagrams, geometrical figures, graphs, flowcharts, or circuits, describe every label, vertex, axis, curve, value, and relationship accurately. Mark uncertain characters as [unclear].'
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
            { type: 'text', text: `Extract all text and interpret all visual elements in "${fileName}".` }
          ]
        }
      ],
      visionRequired: true,
      maxTokens: 8192,
      temperature: 0.1,
      reasoningEffort: 'low'
    });
    const text = response.text.trim();
    if (!text) throw new Error(`No readable text or visual description was extracted from ${fileName}.`);
    ocrStatus = 'complete';
    visualStatus = 'complete';
    pages = [
      {
        pageNumber: 1,
        citationLabel: 'Image 1',
        title: fileName,
        text,
        normalizedText: text,
        visualSummary: text,
        hasImages: true,
        extractionStatus: 'complete',
        extractionConfidence: 0.88
      }
    ];
    fullExtractedText = asMarkedText(pages, 'Image');
  } else {
    throw new Error(`Unsupported file format ".${ext}". Supported: PDF, DOCX, PPTX, JPG, JPEG, PNG, WEBP, TXT, MD, CSV, XLSX.`);
  }

  const lowQualityPages: number[] = [];
  pages = pages.map((page) => {
    const extractionQuality = assessDocumentPageQuality({
      text: page.text,
      visualSummary: (page as ExtractedDocumentPage & { visualSummary?: string }).visualSummary,
      extractionConfidence: page.extractionConfidence,
      hasVisualContent: page.hasImages
    });
    const reliableVisual = Boolean((page as ExtractedDocumentPage & { visualSummary?: string }).visualSummary && isMeaningfulVisualTranscript((page as ExtractedDocumentPage & { visualSummary?: string }).visualSummary || ''));
    if (extractionQuality.watermarkPenalty >= 0.4 && !reliableVisual) {
      lowQualityPages.push(page.pageNumber);
      page.extractionStatus = 'partial';
      warnings.push(`Page ${page.pageNumber} contains repeated text that may be a watermark; extraction is not marked complete.`);
    }
    return { ...page, extractionQuality };
  });

  const totalPages = pages.length;
  const emptyPages: number[] = [];
  const failedPages: number[] = [];
  let processedPages = 0;

  for (const page of pages) {
    const body = stripBoilerplateForScanCheck(page.text || '');
    const isEmpty = !body && !page.visualSummary;
    if (isEmpty) emptyPages.push(page.pageNumber);
    if (page.extractionStatus === 'failed' || (page.isLikelyScanned && !page.visualSummary)) {
      failedPages.push(page.pageNumber);
    } else if (!isEmpty) {
      processedPages++;
    }
  }

  const tablesDetected = pages.reduce((acc, p) => acc + (p.tables?.length || 0), 0);
  const imagesDetected = pages.reduce((acc, p) => acc + (p.hasImages ? 1 : 0), 0);
  const formulaCount = pages.reduce((acc, p) => acc + ((p.text.match(/\$[^$\n]+\$/g) || []).length > 0 ? 1 : 0), 0);
  const chunks = splitDocumentIntoChunks(pages, { documentId: docId, studentId, sourceType: ext });

  let overallStatus: 'complete' | 'partial' | 'failed' = 'complete';
  if (processedPages === 0 || chunks.length === 0) {
    overallStatus = 'failed';
  } else if (failedPages.length > 0 || emptyPages.length > 0 || lowQualityPages.length > 0 || ocrStatus === 'partial' || visualStatus === 'partial' || ocrStatus === 'failed') {
    overallStatus = 'partial';
  }

  const report: ExtractionValidationReport = {
    totalPages,
    processedPages,
    failedPages,
    emptyPages,
    ocrStatus,
    visualStatus,
    tablesDetected,
    imagesDetected,
    chunkCount: chunks.length,
    extractedCharCount: fullExtractedText.length,
    warnings,
    extractionVersion: CURRENT_EXTRACTION_VERSION,
    overallStatus
  };

  const statusSummary =
    overallStatus === 'failed'
      ? `Extraction failed (${processedPages}/${totalPages} locations readable). ${warnings.join(' ')}`
      : overallStatus === 'partial'
        ? `Partially processed: ${processedPages}/${totalPages} locations extracted${failedPages.length ? ` (pages ${failedPages.join(', ')} need review)` : ''}. ${warnings.join(' ')}`
        : `Complete: ${processedPages}/${totalPages} ${ext === 'pptx' ? 'slides' : 'pages/sections'} extracted (${chunks.length} chunks${imagesDetected ? `, ${imagesDetected} visual pages analyzed` : ''}).`;

  return {
    id: docId,
    studentId,
    name: fileName,
    size: buffer.length,
    type: ext,
    pageCount: totalPages || 1,
    pages,
    extractedText: fullExtractedText.trim(),
    uploadedAt: new Date().toISOString(),
    parsedStructure: {
      headings: pages.map((p) => p.title || p.citationLabel || `Location ${p.pageNumber}`),
      slideCount: ext === 'pptx' ? totalPages : undefined,
      tableCount: tablesDetected,
      formulaCount,
      extractionStatus: overallStatus,
      extractionNote: statusSummary.trim(),
      extractedCharCount: fullExtractedText.length,
      extractionVersion: CURRENT_EXTRACTION_VERSION,
      report
    }
  };
}
