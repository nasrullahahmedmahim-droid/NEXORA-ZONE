import JSZip from 'jszip';
import { replaceOfficeMath } from './officeMath';

export interface EmbeddedImageAsset {
  name: string;
  mimeType: string;
  base64: string;
}

export interface ExtractedDocumentPage {
  pageNumber: number;
  title?: string;
  text: string;
  citationLabel?: string;
  tables?: string[];
  hasImages?: boolean;
  isLikelyScanned?: boolean;
  needsVisualReview?: boolean;
  paragraphs?: string[];
  bullets?: string[];
  headingLevel?: number;
  hyperlinks?: string[];
  extractionConfidence?: number;
  extractionStatus?: 'complete' | 'partial' | 'failed';
  normalizedText?: string;
  images?: EmbeddedImageAsset[];
  extractionQuality?: { score: number; textCoverage: number; characterValidity: number; lineDiversity: number; visualConfidence: number; watermarkPenalty: number; warnings: string[] };
  spatialElements?: Array<{ id?: number; type: string; boundingBox?: [number, number, number, number]; content?: string; headingLevel?: number; linkedContentId?: number }>;
}

export interface ExtractedSlide extends ExtractedDocumentPage {
  images: EmbeddedImageAsset[];
}

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    if (code[0] === '#') {
      const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[code.toLowerCase()] || entity;
  });
}

const normalizeText = (value: string) =>
  value
    .normalize('NFKC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/[\t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();

function attr(xml: string, name: string): string | undefined {
  const match = xml.match(new RegExp('(?:^|\\s)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '="([^"]*)"'));
  return match ? decodeXml(match[1]) : undefined;
}

function resolvePackagePath(base: string, target: string): string {
  const parts: string[] = [];
  for (const part of (target.startsWith('/') ? target.slice(1) : `${base}/${target}`).replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(decodeURIComponent(part));
  }
  return parts.join('/');
}

const imageMime = (name: string) =>
  (
    {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      webp: 'image/webp',
      tif: 'image/tiff',
      tiff: 'image/tiff',
      bmp: 'image/bmp',
      svg: 'image/svg+xml'
    } as Record<string, string>
  )[name.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream';

function wordParagraphText(xml: string, relLinks?: Map<string, string>, notes?: Map<string, string>): { text: string; links: string[] } {
  xml = replaceOfficeMath(xml, 'w:t');
  if (notes?.size) {
    xml = xml.replace(/<w:(footnote|endnote)Reference\b([^>]*?)\/?\s*>/gi, (original, kind: string, attrs: string) => {
      const id = attr(attrs, 'w:id');
      const note = notes.get(kind.toLowerCase() + ':' + id);
      if (!note) return original;
      const safe = note.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<w:t> [${kind} ${id}: ${safe}] </w:t>`;
    });
  }
  const links: string[] = [];
  // Expand hyperlinks inline while preserving anchor text
  const expanded = xml.replace(/<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>/gi, (_full, attrs, inner) => {
    const rid = attr(attrs, 'r:id');
    const url = rid ? relLinks?.get(rid) : undefined;
    const anchor = Array.from(inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gi), (m: any) => decodeXml(m[1])).join('').trim();
    if (url) links.push(anchor ? `${anchor} (${url})` : url);
    return url && anchor ? `<w:t>${anchor} (${url})</w:t>` : inner;
  });

  const text = Array.from(
    expanded.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/gi),
    (match) => (match[1] !== undefined ? decodeXml(match[1]) : match[0].startsWith('<w:tab') ? '\t' : '\n')
  )
    .join('')
    .trim();
  return { text, links };
}

/** Extract ordered DOCX headings, paragraphs, nested lists, headers/footers, hyperlinks, tables, and embedded images. */
export async function extractDocxSections(
  input: Uint8Array,
  options: { maxImageBytes?: number; maxTotalImageBytes?: number } = {}
): Promise<ExtractedDocumentPage[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch {
    throw new Error('This Word file is damaged or is not a valid DOCX archive.');
  }
  const bodyFile = zip.files['word/document.xml'];
  if (!bodyFile) throw new Error('This Word file is missing its main document content.');
  const xml = await bodyFile.async('string');
  // Keep note text beside its reference so it follows the section into retrieval.
  const notes = new Map<string, string>();
  for (const kind of ['footnote', 'endnote'] as const) {
    const file = zip.files[`word/${kind}s.xml`];
    if (!file) continue;
    const noteXml = await file.async('string');
    const pattern = new RegExp(`<w:${kind}\\b([^>]*)>([\\s\\S]*?)<\\/w:${kind}>`, 'gi');
    for (const match of noteXml.matchAll(pattern)) {
      const id = attr(match[1], 'w:id');
      if (!id || Number(id) < 1 || attr(match[1], 'w:type')) continue;
      const text = Array.from(match[2].matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gi),
        p => wordParagraphText(p[0]).text).filter(Boolean).join(' ');
      if (text) notes.set(kind + ':' + id, text);
    }
  }

  const relLinks = new Map<string, string>();
  const relImages = new Map<string, string>();
  if (zip.files['word/_rels/document.xml.rels']) {
    const relXml = await zip.files['word/_rels/document.xml.rels'].async('string');
    for (const match of relXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
      const id = attr(match[1], 'Id');
      const type = attr(match[1], 'Type') || '';
      const target = attr(match[1], 'Target');
      if (!id || !target) continue;
      if (type.endsWith('/hyperlink')) relLinks.set(id, target);
      else if (type.endsWith('/image')) relImages.set(id, resolvePackagePath('word', target));
    }
  }

  // Extract header & footer text once so structural context isn't lost
  const headerFooterLines: string[] = [];
  for (const name of Object.keys(zip.files).filter((n) => /^word\/(?:header|footer)\d*\.xml$/i.test(n)).sort()) {
    const hfXml = await zip.files[name].async('string');
    const hfParas = Array.from(hfXml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gi), (m) => wordParagraphText(m[0]).text).filter(Boolean);
    if (hfParas.length) {
      const label = /header/i.test(name) ? 'Document Header' : 'Document Footer';
      headerFooterLines.push(`${label}: ${hfParas.join(' | ')}`);
    }
  }

  const maxImageBytes = options.maxImageBytes ?? 2 * 1024 * 1024;
  const maxTotalImageBytes = options.maxTotalImageBytes ?? 8 * 1024 * 1024;
  let totalImageBytes = 0;

  const collectImages = async (fragmentXml: string): Promise<{ hasDrawing: boolean; images: EmbeddedImageAsset[] }> => {
    const hasDrawing = /<w:(?:drawing|pict)\b/i.test(fragmentXml);
    const embedIds = Array.from(fragmentXml.matchAll(/\br:(?:embed|id)="([^"]+)"/gi), (m) => m[1]);
    const images: EmbeddedImageAsset[] = [];
    for (const rid of embedIds) {
      const imagePath = relImages.get(rid);
      if (!imagePath || !zip.files[imagePath] || zip.files[imagePath].dir) continue;
      const bytes = await zip.files[imagePath].async('uint8array');
      if (bytes.length > maxImageBytes || totalImageBytes + bytes.length > maxTotalImageBytes) continue;
      totalImageBytes += bytes.length;
      images.push({
        name: imagePath.split('/').pop() || imagePath,
        mimeType: imageMime(imagePath),
        base64: Buffer.from(bytes).toString('base64')
      });
    }
    return { hasDrawing, images };
  };

  const blocks: Array<{ kind: 'paragraph' | 'table'; xml: string }> = [];
  const body = xml.match(/<w:body(?:\s[^>]*)?>([\s\S]*?)<\/w:body>/i)?.[1] || xml;
  const blockPattern = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/gi;
  for (const match of body.matchAll(blockPattern)) {
    blocks.push({ kind: match[0].startsWith('<w:tbl') ? 'table' : 'paragraph', xml: match[0] });
  }

  const sections: ExtractedDocumentPage[] = [];
  let paragraphs: string[] = [];
  let bullets: string[] = [];
  let tables: string[] = [];
  let hyperlinks: string[] = [];
  let sectionImages: EmbeddedImageAsset[] = [];
  let heading: string | undefined;
  let headingLevel: number | undefined;
  let hasImages = false;

  const flush = () => {
    if (!paragraphs.length && !tables.length && !heading && !sectionImages.length) return;
    const pageNumber = sections.length + 1;
    const formattedTables = tables.map((table, index) => {
      const rows = table.split('\n').filter(Boolean);
      if (rows.length >= 2) {
        const colCount = rows[0].split(' | ').length;
        const divider = Array.from({ length: colCount }, () => '---').join(' | ');
        return `Table ${index + 1}:\n| ${rows[0]} |\n| ${divider} |\n${rows.slice(1).map((r) => `| ${r} |`).join('\n')}`;
      }
      return `Table ${index + 1}:\n${table}`;
    });
    const text = [
      heading,
      ...paragraphs,
      ...formattedTables,
      pageNumber === 1 && headerFooterLines.length ? `[Document Metadata]\n${headerFooterLines.join('\n')}` : ''
    ]
      .filter(Boolean)
      .join('\n\n');

    sections.push({
      pageNumber,
      citationLabel: `Section ${pageNumber}`,
      title: heading,
      headingLevel,
      text: text || (hasImages ? '[Embedded image/diagram section]' : ''),
      normalizedText: normalizeText(text || (hasImages ? '[Embedded image/diagram section]' : '')),
      paragraphs: [...paragraphs],
      bullets: [...bullets],
      tables: [...tables],
      hyperlinks: hyperlinks.length ? [...new Set(hyperlinks)] : undefined,
      extractionConfidence: hasImages ? 0.85 : 0.96,
      extractionStatus: hasImages ? 'partial' : 'complete',
      hasImages,
      images: sectionImages.length ? [...sectionImages] : undefined
    });
    paragraphs = [];
    bullets = [];
    tables = [];
    hyperlinks = [];
    sectionImages = [];
    heading = undefined;
    headingLevel = undefined;
    hasImages = false;
  };

  for (const block of blocks) {
    if (block.kind === 'table') {
      const imgInfo = await collectImages(block.xml);
      if (imgInfo.hasDrawing || imgInfo.images.length) {
        hasImages = true;
        sectionImages.push(...imgInfo.images);
      }
      const rows = Array.from(block.xml.matchAll(/<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/gi), (row) =>
        Array.from(row[1].matchAll(/<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/gi), (cell) => {
          const cellParts = Array.from(cell[1].matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gi), (p) => {
            const parsed = wordParagraphText(p[0], relLinks, notes);
            hyperlinks.push(...parsed.links);
            return parsed.text;
          }).filter(Boolean);
          return cellParts.join(' / ').replace(/\|/g, '\\|');
        }).join(' | ')
      ).filter((row) => row.replace(/[|\s]/g, ''));
      if (rows.length) tables.push(rows.join('\n'));
      continue;
    }

    const imgInfo = await collectImages(block.xml);
    if (imgInfo.hasDrawing || imgInfo.images.length) {
      hasImages = true;
      sectionImages.push(...imgInfo.images);
    }

    const { text, links } = wordParagraphText(block.xml, relLinks, notes);
    hyperlinks.push(...links);
    if (!text) continue;

    const style = block.xml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i)?.[1] || '';
    const level = style.match(/Heading\s*(\d+)/i)?.[1] || style.match(/heading(\d+)/i)?.[1] || (style === 'Title' ? '1' : undefined);
    const hasList = /<w:numPr\b/i.test(block.xml);
    const listLevel = Number(block.xml.match(/<w:ilvl\b[^>]*w:val="(\d+)"/i)?.[1] || 0);
    if (level && Number(level) <= 4) {
      flush();
      heading = text;
      headingLevel = Number(level);
    } else {
      const indent = listLevel > 0 ? '  '.repeat(Math.min(4, listLevel)) : '';
      paragraphs.push(hasList ? `${indent}• ${text}` : text);
      if (hasList) bullets.push(text);
    }
  }
  flush();

  if (!sections.length) throw new Error('No readable paragraphs or tables were found in this Word document.');
  return sections;
}

function paragraphText(xml: string): string[] {
  xml = replaceOfficeMath(xml, 'a:t');
  return Array.from(xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/gi), ([, paragraph]) => {
    const content = Array.from(paragraph.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi), ([, text]) => decodeXml(text))
      .join('')
      .trim();
    const properties = paragraph.match(/<a:pPr(?:\s[^>]*)?>([\s\S]*?)<\/a:pPr>/i)?.[1] || '';
    const bullet = properties.match(/<a:buChar\b([^>]*)\/?\s*>/i);
    const automatic = /<a:buAutoNum\b/i.test(properties);
    const lvl = Number(attr(properties, 'lvl') || 0);
    const indent = lvl > 0 ? '  '.repeat(Math.min(4, lvl)) : '';
    if (!content) return '';
    if (bullet) return `${indent}${attr(bullet[1], 'char') || '•'} ${content}`;
    if (automatic) return `${indent}1. ${content}`;
    return content;
  }).filter(Boolean);
}

function tableRows(xml: string): string[] {
  return Array.from(xml.matchAll(/<a:tbl(?:\s[^>]*)?>([\s\S]*?)<\/a:tbl>/gi), ([, table]) => {
    const rows = Array.from(table.matchAll(/<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/gi), ([, row]) =>
      Array.from(row.matchAll(/<a:tc(?:\s[^>]*)?>([\s\S]*?)<\/a:tc>/gi), ([, cell]) =>
        paragraphText(cell).join(' / ').replace(/\|/g, '\\|')
      ).join(' | ')
    ).filter((row) => row.replace(/[|\s]/g, ''));
    return rows.length ? rows.join('\n') : '';
  }).filter(Boolean);
}

function extractChartSummary(chartXml: string): string {
  const titleParts = Array.from(chartXml.matchAll(/<c:title\b[\s\S]*?<\/c:title>/gi), (m) => paragraphText(m[0]).join(' ')).filter(Boolean);
  const categories = Array.from(chartXml.matchAll(/<c:cat\b[\s\S]*?<\/c:cat>/gi), (m) =>
    Array.from(m[0].matchAll(/<c:v(?:\s[^>]*)?>([\s\S]*?)<\/c:v>/gi), (v) => decodeXml(v[1])).join(', ')
  ).filter(Boolean);
  const chartKind = chartXml.match(/<c:(barChart|lineChart|pieChart|scatterChart|areaChart|bubbleChart|radarChart|doughnutChart)\b/i)?.[1];
  const points = (xml: string, field: string): Array<{ index: number; value: string }> => {
    const section = xml.match(new RegExp(`<c:${field}\\b[^>]*>([\\s\\S]*?)<\\/c:${field}>`, 'i'))?.[1] || '';
    return Array.from(section.matchAll(/<c:pt\b([^>]*)>([\s\S]*?)<\/c:pt>/gi), (point) => ({
      index: Number(attr(point[1], 'idx') ?? 0),
      value: decodeXml(point[2].match(/<c:v(?:\s[^>]*)?>([\s\S]*?)<\/c:v>/i)?.[1] || '')
    })).filter(point => Number.isInteger(point.index) && point.index >= 0 && point.value).sort((a, b) => a.index - b.index);
  };
  const seriesBlocks = Array.from(chartXml.matchAll(/<c:ser\b[\s\S]*?<\/c:ser>/gi), (m) => {
    const sXml = m[0];
    const name = sXml.match(/<c:tx\b[\s\S]*?<c:v(?:\s[^>]*)?>([\s\S]*?)<\/c:v>/i)?.[1] || 'Series';
    const xs = points(sXml, 'xVal');
    const ys = points(sXml, 'yVal');
    const sizes = points(sXml, 'bubbleSize');
    if (xs.length || ys.length) {
      const indices = Array.from(new Set([...xs, ...ys, ...sizes].map(p => p.index))).sort((a, b) => a - b);
      const values = indices.map(index => {
        const x = xs.find(p => p.index === index)?.value ?? '?';
        const y = ys.find(p => p.index === index)?.value ?? '?';
        const size = sizes.find(p => p.index === index)?.value;
        return `point ${index + 1} (x=${x}, y=${y}${size ? ', size=' + size : ''})`;
      });
      return `${decodeXml(name)}: ${values.join('; ')}`;
    }
    const cats = points(sXml, 'cat');
    const valsByIndex = points(sXml, 'val');
    if (cats.length && valsByIndex.length) {
      return `${decodeXml(name)}: ${valsByIndex.map(p => `${cats.find(c => c.index === p.index)?.value ?? 'index ' + p.index}=${p.value}`).join('; ')}`;
    }
    const vals = Array.from(sXml.matchAll(/<c:val\b[\s\S]*?<\/c:val>/gi), (vm) =>
      Array.from(vm[0].matchAll(/<c:v(?:\s[^>]*)?>([\s\S]*?)<\/c:v>/gi), (v) => decodeXml(v[1])).join(', ')
    ).filter(Boolean);
    return `${decodeXml(name)}: ${vals.join('; ')}`;
  }).filter(Boolean);
  return [titleParts.length ? `Chart: ${titleParts.join(' ')}` : 'Embedded Chart', chartKind ? `Chart type: ${chartKind}` : '', categories.length ? `Categories: ${categories.join(' | ')}` : '', ...seriesBlocks]
    .filter(Boolean)
    .join('\n');
}

function extractSmartArtText(diagramXml: string): string {
  const nodes = Array.from(diagramXml.matchAll(/<dgm:pt\b[\s\S]*?<\/dgm:pt>/gi), (m) => paragraphText(m[0]).join(' ')).filter(Boolean);
  return nodes.length ? `SmartArt / Diagram nodes: ${Array.from(new Set(nodes)).join(' → ')}` : '';
}

export async function extractPptxSlides(
  input: Uint8Array,
  options: { maxImageBytes?: number; maxTotalImageBytes?: number } = {}
): Promise<ExtractedSlide[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch {
    throw new Error('This PowerPoint file is damaged or is not a valid PPTX archive.');
  }
  let slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)\.xml/i)?.[1]) - Number(b.match(/slide(\d+)\.xml/i)?.[1]));
  const presentation = zip.files['ppt/presentation.xml'];
  const presentationRels = zip.files['ppt/_rels/presentation.xml.rels'];
  if (presentation && presentationRels) {
    const presentationXml = await presentation.async('string');
    const relXml = await presentationRels.async('string');
    const targets = new Map<string, string>();
    for (const match of relXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
      const id = attr(match[1], 'Id');
      const target = attr(match[1], 'Target');
      if (id && target) targets.set(id, resolvePackagePath('ppt', target));
    }
    const ordered = Array.from(presentationXml.matchAll(/<p:sldId\b([^>]*)\/?\s*>/gi), (match) => {
      const relationId = attr(match[1], 'r:id');
      return relationId ? targets.get(relationId) : undefined;
    }).filter((name): name is string => Boolean(name && zip.files[name]));
    if (ordered.length) slideNames = [...ordered, ...slideNames.filter((name) => !ordered.includes(name))];
  }
  if (!slideNames.length) throw new Error('This PowerPoint file contains no readable slides.');

  const maxImageBytes = options.maxImageBytes ?? 2 * 1024 * 1024;
  const maxTotalImageBytes = options.maxTotalImageBytes ?? 8 * 1024 * 1024;
  let imageBytes = 0;
  const output: ExtractedSlide[] = [];

  for (let slideIndex = 0; slideIndex < slideNames.length; slideIndex++) {
    const name = slideNames[slideIndex];
    const internalSlideNumber = Number(name.match(/slide(\d+)\.xml/i)?.[1]);
    const number = slideIndex + 1;
    const xml = await zip.files[name].async('string');
    const tableXml: string[] = [];
    const bodyXml = xml.replace(/<a:tbl(?:\s[^>]*)?>[\s\S]*?<\/a:tbl>/gi, (table) => {
      tableXml.push(table);
      return '';
    });
    const paragraphs = paragraphText(bodyXml);
    const tables = tableXml.flatMap(tableRows);
    const relsName = `ppt/slides/_rels/slide${internalSlideNumber}.xml.rels`;
    const rels = zip.files[relsName] ? await zip.files[relsName].async('string') : '';
    const relMap = new Map<string, { type: string; target: string }>();
    for (const match of rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
      const id = attr(match[1], 'Id');
      const type = attr(match[1], 'Type');
      const target = attr(match[1], 'Target');
      if (id && type && target) relMap.set(id, { type, target });
    }

    const imageIds = Array.from(xml.matchAll(/<a:blip\b[^>]*\br:embed="([^"]+)"/gi), (match) => match[1]);
    const images: ExtractedSlide['images'] = [];
    for (const id of imageIds) {
      const relation = relMap.get(id);
      if (!relation?.type.endsWith('/image')) continue;
      const imagePath = resolvePackagePath('ppt/slides', relation.target);
      const item = zip.files[imagePath];
      if (!item || item.dir) continue;
      const bytes = await item.async('uint8array');
      if (bytes.length > maxImageBytes || imageBytes + bytes.length > maxTotalImageBytes) continue;
      imageBytes += bytes.length;
      images.push({
        name: imagePath.split('/').pop() || imagePath,
        mimeType: imageMime(imagePath),
        base64: Buffer.from(bytes).toString('base64')
      });
    }

    // Extract charts & SmartArt data linked to this slide
    const chartNotes: string[] = [];
    for (const rel of relMap.values()) {
      const targetPath = resolvePackagePath('ppt/slides', rel.target);
      if (rel.type.endsWith('/chart') && zip.files[targetPath]) {
        const chartXml = await zip.files[targetPath].async('string');
        const summary = extractChartSummary(chartXml);
        if (summary) chartNotes.push(summary);
      } else if (rel.type.endsWith('/diagramData') && zip.files[targetPath]) {
        const diagXml = await zip.files[targetPath].async('string');
        const summary = extractSmartArtText(diagXml);
        if (summary) chartNotes.push(summary);
      }
    }

    const title = paragraphs[0]?.slice(0, 180);
    const notesRelation = Array.from(relMap.values()).find((item) => item.type.endsWith('/notesSlide'));
    let notes = '';
    if (notesRelation?.target) {
      const notesPath = resolvePackagePath('ppt/slides', notesRelation.target);
      if (zip.files[notesPath]) {
        const notesXml = await zip.files[notesPath].async('string');
        const noteParas = paragraphText(notesXml).filter((text) => text !== String(number) && text !== title);
        if (noteParas.length) notes = `Speaker notes:\n${noteParas.join('\n')}`;
      }
    }

    const hasShapes = /<p:(?:cxnSp|grpSp)\b/i.test(xml) || chartNotes.length > 0;
    const content = [
      paragraphs.join('\n'),
      ...tables.map((table, index) => `Table ${index + 1}:\n${table}`),
      ...chartNotes,
      notes
    ].filter(Boolean);
    const text =
      content.join('\n\n') ||
      (imageIds.length || hasShapes
        ? '[No selectable text found; this slide contains embedded visual material.]'
        : '[No selectable text found on this slide.]');

    output.push({
      pageNumber: number,
      citationLabel: `Slide ${number}`,
      title,
      tables,
      hasImages: imageIds.length > 0 || hasShapes,
      text,
      normalizedText: normalizeText(text),
      images
    });
  }
  return output;
}

export async function extractXlsxSheets(input: Uint8Array): Promise<ExtractedDocumentPage[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch {
    throw new Error('This spreadsheet is damaged or is not a valid XLSX archive.');
  }
  const workbook = zip.files['xl/workbook.xml'];
  const relationships = zip.files['xl/_rels/workbook.xml.rels'];
  if (!workbook || !relationships) throw new Error('This XLSX file is missing its workbook index.');
  const workbookXml = await workbook.async('string');
  const relXml = await relationships.async('string');
  const rels = new Map<string, string>();
  for (const match of relXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
    const id = attr(match[1], 'Id');
    const target = attr(match[1], 'Target');
    if (id && target) rels.set(id, resolvePackagePath('xl', target));
  }
  const shared: string[] = [];
  if (zip.files['xl/sharedStrings.xml']) {
    const sharedXml = await zip.files['xl/sharedStrings.xml'].async('string');
    for (const match of sharedXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi)) {
      shared.push(
        Array.from(match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi), ([, text]) => decodeXml(text)).join('')
      );
    }
  }
  const sheets: ExtractedDocumentPage[] = [];
  const sheetMatches = Array.from(workbookXml.matchAll(/<sheet\b([^>]*)\/?\s*>/gi));
  for (let i = 0; i < sheetMatches.length; i++) {
    const sheetName = attr(sheetMatches[i][1], 'name') || `Sheet ${i + 1}`;
    const relId = attr(sheetMatches[i][1], 'r:id');
    const sheetPath = relId ? rels.get(relId) : undefined;
    if (!sheetPath || !zip.files[sheetPath]) continue;
    const sheetXml = await zip.files[sheetPath].async('string');
    const rows: string[] = [];
    for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/gi)) {
      const rowNumber = attr(rowMatch[1], 'r') || String(rows.length + 1);
      const cells: string[] = [];
      for (const cell of rowMatch[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const address = attr(cell[1], 'r') || '';
        const type = attr(cell[1], 't');
        const value = cell[2].match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i)?.[1];
        const inline = cell[2].match(/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/i)?.[1];
        const formula = cell[2].match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/i)?.[1];
        let text =
          type === 's' && value
            ? shared[Number(value)] || ''
            : inline
              ? Array.from(inline.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi), ([, v]) => decodeXml(v)).join('')
              : value
                ? decodeXml(value)
                : '';
        if (formula) text += ` (formula: ${decodeXml(formula)})`;
        if (text.trim()) cells.push(`${address}: ${text.trim()}`);
      }
      if (cells.length) rows.push(`Row ${rowNumber}: ${cells.join(' | ')}`);
    }
    const text = rows.join('\n') || '[No non-empty cells found on this sheet.]';
    sheets.push({
      pageNumber: sheets.length + 1,
      citationLabel: `Sheet ${sheetName}`,
      title: sheetName,
      text,
      normalizedText: normalizeText(text)
    });
  }
  if (!sheets.length) throw new Error('This spreadsheet has no readable worksheets.');
  return sheets;
}

const WATERMARK_LINE_PATTERN = /^(?:ourdiu\.com\s*\|.*|diuqbank\s+trace.*|page\s+\d+(?:\s+of\s+\d+)?|\d+)$/i;
const MATH_SIGNAL_PATTERN = /\b(?:problem|solve|differential|equation|integral|matrix|vector|statistics|laplace|fourier|derivative|ode|ivp|theorem|proof|induction|graph|isomorphic)\b|[∫∑√∂∆∇∞≤≥≠±∈∀∃⊂⊆∪∩]|[\uE000-\uF8FF]/iu;

export function stripBoilerplateForScanCheck(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !WATERMARK_LINE_PATTERN.test(line) && !/No selectable text found/i.test(line))
    .join(' ')
    .trim();
}

export function isLikelyScannedPdfPage(text: string, hasLargeRaster: boolean = false): boolean {
  return stripBoilerplateForScanCheck(text || '').length < 90 || hasLargeRaster;
}

interface TextRunItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function assembleLinesFromItems(items: TextRunItem[]): string {
  if (!items.length) return '';
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Array<{ y: number; runs: TextRunItem[] }> = [];
  for (const item of sorted) {
    const tolerance = Math.max(3, item.h * 0.45);
    const existing = lines.find((line) => Math.abs(line.y - item.y) <= tolerance);
    if (existing) existing.runs.push(item);
    else lines.push({ y: item.y, runs: [item] });
  }
  return lines
    .map((line) => {
      line.runs.sort((a, b) => a.x - b.x);
      let out = '';
      let prevEnd = -1;
      for (const run of line.runs) {
        if (prevEnd >= 0 && run.x - prevEnd > Math.max(2, run.h * 0.25) && !out.endsWith(' ') && !run.str.startsWith(' ')) {
          out += ' ';
        }
        out += run.str;
        prevEnd = run.x + run.w;
      }
      return out.trim();
    })
    .filter(Boolean)
    .join('\n');
}

function layoutAwarePdfText(items: TextRunItem[], pageWidth: number): { text: string; title?: string; isTwoColumn: boolean } {
  if (!items.length) return { text: '', isTwoColumn: false };
  const midX = pageWidth * 0.5;
  const bodyItems = items.filter((it) => it.str.trim().length > 0);
  if (!bodyItems.length) return { text: '', isTwoColumn: false };

  // Detect two-column layout: substantial items clearly on left half AND right half, few crossing midpoint
  const leftOnly = bodyItems.filter((it) => it.x + it.w < midX - 8);
  const rightOnly = bodyItems.filter((it) => it.x > midX + 8);
  const crossing = bodyItems.filter((it) => it.x < midX - 8 && it.x + it.w > midX + 8);
  const isTwoColumn =
    leftOnly.length >= 12 &&
    rightOnly.length >= 12 &&
    crossing.length < Math.min(leftOnly.length, rightOnly.length) * 0.25;

  let assembled = '';
  if (isTwoColumn) {
    const topCrossings = crossing.filter((it) => it.y > Math.max(...leftOnly.map((l) => l.y)) - 40);
    const bottomCrossings = crossing.filter((it) => !topCrossings.includes(it));
    assembled = [
      assembleLinesFromItems(topCrossings),
      assembleLinesFromItems(leftOnly),
      assembleLinesFromItems(rightOnly),
      assembleLinesFromItems(bottomCrossings)
    ]
      .filter(Boolean)
      .join('\n\n');
  } else {
    assembled = assembleLinesFromItems(bodyItems);
  }

  // Heading heuristic: largest font size line near top
  const heights = bodyItems.map((it) => it.h).filter((h) => h > 0).sort((a, b) => a - b);
  const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 10;
  const headingItem = bodyItems
    .filter((it) => it.h >= medianH * 1.25 && it.str.trim().length >= 3 && !WATERMARK_LINE_PATTERN.test(it.str.trim()))
    .sort((a, b) => b.y - a.y)[0];

  return {
    text: assembled,
    title: headingItem ? headingItem.str.trim().slice(0, 180) : undefined,
    isTwoColumn
  };
}

/**
 * Layout-aware PDF extraction using pdfjs-dist + pdf-parse:
 * - Detects multi-column layouts and preserves reading order
 * - Extracts tables, hyperlinks, and embedded image counts per page
 * - Flags scanned/watermark-only/math/visual pages accurately for vision review
 */
export async function extractPdfPages(input: Uint8Array): Promise<ExtractedDocumentPage[]> {
  const mod: any = await import('pdf-parse');
  if (!mod.PDFParse) throw new Error('Page-aware PDF text extraction is unavailable.');

  const parser = new mod.PDFParse({ data: input });
  let pdfjsDoc: any = null;

  try {
    const [textResult, imgResult, tableResult] = await Promise.all([
      parser.getText(),
      parser.getImage({ imageDataUrl: false, imageBuffer: false }).catch(() => ({ pages: [] })),
      parser.getTable().catch(() => ({ pages: [] }))
    ]);

    try {
      const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
      pdfjsDoc = await pdfjs.getDocument({ data: new Uint8Array(input), verbosity: 0 }).promise;
    } catch {
      pdfjsDoc = null;
    }

    const rawPages: Array<{ num: number; text: string }> = textResult.pages || [];
    const totalPages = pdfjsDoc?.numPages || rawPages.length;
    const output: ExtractedDocumentPage[] = [];

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
      const fallbackRaw = rawPages.find((p) => p.num === pageNumber)?.text || '';
      let layoutText = fallbackRaw;
      let detectedTitle: string | undefined;
      let pageWidth = 612;
      let pageHeight = 792;

      if (pdfjsDoc) {
        try {
          const pdfPage = await pdfjsDoc.getPage(pageNumber);
          const viewport = pdfPage.getViewport({ scale: 1 });
          pageWidth = viewport.width || 612;
          pageHeight = viewport.height || 792;
          const tc = await pdfPage.getTextContent();
          const runs: TextRunItem[] = (tc.items || [])
            .filter((item: any) => typeof item.str === 'string' && item.str.trim())
            .map((item: any) => ({
              str: item.str,
              x: Number(item.transform?.[4]) || 0,
              y: Number(item.transform?.[5]) || 0,
              w: Number(item.width) || 0,
              h: Number(item.height) || Math.abs(Number(item.transform?.[3])) || 10
            }));
          const assembled = layoutAwarePdfText(runs, pageWidth);
          if (assembled.text.trim()) {
            layoutText = assembled.text;
            detectedTitle = assembled.title;
          }
        } catch {
          // Fall back to pdf-parse getText output for this page
        }
      }

      const imgPage = (imgResult.pages || []).find((p: any) => p.pageNumber === pageNumber);
      const pageImages = imgPage?.images || [];
      const hasImages = pageImages.length > 0;
      const hasLargeScanImage = pageImages.some(
        (img: any) => (Number(img.width) >= 600 && Number(img.height) >= 600) || Number(img.width) * Number(img.height) >= 400_000
      );

      const tblPage = (tableResult.pages || []).find((p: any, idx: number) => (p.pageNumber ?? idx + 1) === pageNumber);
      const extractedTables: string[] = (tblPage?.tables || [])
        .map((tbl: any) => (Array.isArray(tbl) ? tbl.map((row: any) => (Array.isArray(row) ? row.join(' | ') : String(row))).join('\n') : ''))
        .filter((s: string) => s.trim().length > 0);

      const meaningful = stripBoilerplateForScanCheck(layoutText);
      // PDF image extraction can miss raster page backgrounds. Very sparse
      // selectable text is itself a scan signal (often only a watermark/footer).
      const isLikelyScanned = isLikelyScannedPdfPage(layoutText, hasLargeScanImage);
      const hasMathOrReplacement = /\uFFFD/.test(layoutText) || MATH_SIGNAL_PATTERN.test(layoutText);
      const needsVisualReview = isLikelyScanned || hasImages || hasMathOrReplacement || meaningful.length < 40;

      const text = layoutText.trim()
        ? layoutText.trim()
        : '[No selectable text found on this page.]';

      output.push({
        pageNumber,
        citationLabel: `Page ${pageNumber}`,
        title: detectedTitle,
        text: extractedTables.length
          ? `${text}\n\n${extractedTables.map((t, i) => `Table ${i + 1}:\n${t}`).join('\n\n')}`
          : text,
        normalizedText: normalizeText(text),
        tables: extractedTables.length ? extractedTables : undefined,
        hasImages,
        isLikelyScanned,
        needsVisualReview,
        extractionConfidence: isLikelyScanned ? 0.15 : hasImages ? 0.78 : 0.94,
        extractionStatus: isLikelyScanned ? 'partial' : 'complete'
      });
    }

    return output;
  } finally {
    await pdfjsDoc?.destroy?.();
    await parser.destroy?.();
  }
}
