import JSZip from 'jszip';

export interface ExtractedDocumentPage {
  pageNumber: number;
  title?: string;
  text: string;
  citationLabel?: string;
  tables?: string[];
  hasImages?: boolean;
  paragraphs?: string[];
  bullets?: string[];
  headingLevel?: number;
  extractionConfidence?: number;
  extractionStatus?: 'complete' | 'partial' | 'failed';
  normalizedText?: string;
}

export interface ExtractedSlide extends ExtractedDocumentPage {
  images: Array<{ name: string; mimeType: string; base64: string }>;
}

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    if (code[0] === '#') {
      const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string,string>)[code.toLowerCase()] || entity;
  });
}
const normalizeText = (value:string) => value.normalize('NFKC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,' ').replace(/[\t ]+/g,' ').replace(/ *\n */g,'\n').trim();

function wordParagraphText(xml: string): string {
  return Array.from(xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/gi), match =>
    match[1] !== undefined ? decodeXml(match[1]) : match[0].startsWith('<w:tab') ? '\t' : '\n').join('').trim();
}

/** Extract ordered DOCX headings, paragraphs, bullets and table rows. Labels are sections, not invented print-page numbers. */
export async function extractDocxSections(input: Uint8Array): Promise<ExtractedDocumentPage[]> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(input); } catch { throw new Error('This Word file is damaged or is not a valid DOCX archive.'); }
  const bodyFile = zip.files['word/document.xml'];
  if (!bodyFile) throw new Error('This Word file is missing its main document content.');
  const xml = await bodyFile.async('string');
  const blocks: Array<{ kind:'paragraph'|'table'; xml:string }> = [];
  const body = xml.match(/<w:body(?:\s[^>]*)?>([\s\S]*?)<\/w:body>/i)?.[1] || xml;
  const blockPattern = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/gi;
  for (const match of body.matchAll(blockPattern)) blocks.push({ kind: match[0].startsWith('<w:tbl') ? 'table' : 'paragraph', xml: match[0] });
  const sections: ExtractedDocumentPage[] = [];
  let paragraphs: string[] = [], bullets: string[] = [], tables: string[] = [], heading: string | undefined, headingLevel: number | undefined, hasImages = false;
  const flush = () => {
    if (!paragraphs.length && !tables.length && !heading) return;
    const pageNumber = sections.length + 1;
    const text = [heading, ...paragraphs, ...tables.map((table,index)=>`Table ${index+1}:\n${table}`)].filter(Boolean).join('\n\n');
    sections.push({ pageNumber, citationLabel:`Section ${pageNumber}`, title:heading, headingLevel, text, normalizedText:normalizeText(text), paragraphs:[...paragraphs], bullets:[...bullets], tables:[...tables],
      extractionConfidence:.94, extractionStatus:hasImages?'partial':'complete', hasImages });
    paragraphs=[]; bullets=[]; tables=[]; heading=undefined; headingLevel=undefined; hasImages=false;
  };
  for (const block of blocks) {
    if (block.kind === 'table') {
      if(/<w:(?:drawing|pict)\b/i.test(block.xml)) hasImages=true;
      const rows=Array.from(block.xml.matchAll(/<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/gi), row=>Array.from(row[1].matchAll(/<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/gi), cell=>Array.from(cell[1].matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gi),p=>wordParagraphText(p[0])).filter(Boolean).join(' / ')).join(' | ')).filter(row=>row.replace(/[|\s]/g,''));
      if(rows.length) tables.push(rows.join('\n'));
      continue;
    }
    if(/<w:(?:drawing|pict)\b/i.test(block.xml)) hasImages=true;
    const text=wordParagraphText(block.xml); if(!text) continue;
    const style=block.xml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i)?.[1] || '';
    const level=style.match(/Heading\s*(\d+)/i)?.[1] || style.match(/heading(\d+)/i)?.[1];
    const hasList=/<w:numPr\b/i.test(block.xml);
    if(level && Number(level)<=3){ flush(); heading=text; headingLevel=Number(level); }
    else { paragraphs.push(hasList?`• ${text}`:text); if(hasList) bullets.push(text); }
  }
  flush();
  if(!sections.length) throw new Error('No readable paragraphs or tables were found in this Word document.');
  // Detected drawings are flagged; this text extractor does not claim to interpret them.
  return sections;
}

function attr(xml: string, name: string): string | undefined {
  const match = xml.match(new RegExp('(?:^|\\s)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '="([^"]*)"'));
  return match ? decodeXml(match[1]) : undefined;
}

function paragraphText(xml: string): string[] {
  return Array.from(xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/gi), ([, paragraph]) => {
    const content=Array.from(paragraph.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi), ([, text]) => decodeXml(text)).join('').trim();
    const properties=paragraph.match(/<a:pPr(?:\s[^>]*)?>([\s\S]*?)<\/a:pPr>/i)?.[1] || '';
    const bullet=properties.match(/<a:buChar\b([^>]*)\/?\s*>/i);
    const automatic=/<a:buAutoNum\b/i.test(properties);
    if(!content)return '';
    if(bullet)return `${attr(bullet[1],'char')||'•'} ${content}`;
    if(automatic)return `1. ${content}`;
    return content;
  }).filter(Boolean);
}

function tableRows(xml: string): string[] {
  return Array.from(xml.matchAll(/<a:tbl(?:\s[^>]*)?>([\s\S]*?)<\/a:tbl>/gi), ([, table]) => {
    const rows = Array.from(table.matchAll(/<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/gi), ([, row]) =>
      Array.from(row.matchAll(/<a:tc(?:\s[^>]*)?>([\s\S]*?)<\/a:tc>/gi), ([, cell]) => paragraphText(cell).join(' / ').replace(/\|/g, '\\|'))
        .join(' | ')
    ).filter((row) => row.replace(/[|\s]/g, ''));
    return rows.length ? rows.join('\n') : '';
  }).filter(Boolean);
}

function resolvePackagePath(base: string, target: string): string {
  const parts: string[] = [];
  for (const part of (target.startsWith('/') ? target.slice(1) : `${base}/${target}`).replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(decodeURIComponent(part));
  }
  return parts.join('/');
}

const imageMime = (name: string) => ({ png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', tif:'image/tiff', tiff:'image/tiff', bmp:'image/bmp', svg:'image/svg+xml' } as Record<string,string>)[name.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream';

export async function extractPptxSlides(input: Uint8Array, options: { maxImageBytes?: number; maxTotalImageBytes?: number } = {}): Promise<ExtractedSlide[]> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(input); } catch { throw new Error('This PowerPoint file is damaged or is not a valid PPTX archive.'); }
  let slideNames = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)\.xml/i)?.[1]) - Number(b.match(/slide(\d+)\.xml/i)?.[1]));
  const presentation = zip.files['ppt/presentation.xml'];
  const presentationRels = zip.files['ppt/_rels/presentation.xml.rels'];
  if (presentation && presentationRels) {
    const presentationXml = await presentation.async('string');
    const relXml = await presentationRels.async('string');
    const targets = new Map<string, string>();
    for (const match of relXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
      const id = attr(match[1], 'Id'), target = attr(match[1], 'Target');
      if (id && target) targets.set(id, resolvePackagePath('ppt', target));
    }
    const ordered = Array.from(presentationXml.matchAll(/<p:sldId\b([^>]*)\/?\s*>/gi), (match) => {
      const relationId = attr(match[1], 'r:id');
      return relationId ? targets.get(relationId) : undefined;
    }).filter((name): name is string => Boolean(name && zip.files[name]));
    if (ordered.length) slideNames = [...ordered, ...slideNames.filter((name) => !ordered.includes(name))];
  }
  if (!slideNames.length) throw new Error('This PowerPoint file contains no readable slides.');  if (!slideNames.length) throw new Error('This PowerPoint file contains no readable slides.');
  const maxImageBytes = options.maxImageBytes ?? 2 * 1024 * 1024;
  const maxTotalImageBytes = options.maxTotalImageBytes ?? 8 * 1024 * 1024;
  let imageBytes = 0;
  const output: ExtractedSlide[] = [];

  for (let slideIndex = 0; slideIndex < slideNames.length; slideIndex++) {
    const name = slideNames[slideIndex];
    const internalSlideNumber = Number(name.match(/slide(\d+)\.xml/i)?.[1]);
    const number = slideIndex + 1;    const xml = await zip.files[name].async('string');
    const tableXml: string[] = [];
    const bodyXml = xml.replace(/<a:tbl(?:\s[^>]*)?>[\s\S]*?<\/a:tbl>/gi, (table) => { tableXml.push(table); return ''; });
    const paragraphs = paragraphText(bodyXml);
    const tables = tableXml.flatMap(tableRows);
    const relsName = `ppt/slides/_rels/slide${internalSlideNumber}.xml.rels`;
    const rels = zip.files[relsName] ? await zip.files[relsName].async('string') : '';
    const relMap = new Map<string, { type: string; target: string }>();
    for (const match of rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
      const id = attr(match[1], 'Id'), type = attr(match[1], 'Type'), target = attr(match[1], 'Target');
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
      images.push({ name: imagePath.split('/').pop() || imagePath, mimeType: imageMime(imagePath), base64: Buffer.from(bytes).toString('base64') });
    }
    const title = paragraphs[0]?.slice(0, 180);
    const notesRelation = Array.from(rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi))
      .map((match) => ({ type: attr(match[1], 'Type'), target: attr(match[1], 'Target') }))
      .find((item) => item.type?.endsWith('/notesSlide') && item.target);
    let notes = '';
    if (notesRelation?.target) {
      const notesPath = resolvePackagePath('ppt/slides', notesRelation.target);
      if (zip.files[notesPath]) {
        const notesXml = await zip.files[notesPath].async('string');
        const noteParas = paragraphText(notesXml).filter((text) => text !== String(number) && text !== title);
        if (noteParas.length) notes = `Speaker notes:\n${noteParas.join('\n')}`;
      }
    }
    const content = [paragraphs.join('\n'), ...tables.map((table, index) => `Table ${index + 1}:\n${table}`), notes].filter(Boolean);
    const text=content.join('\n\n') || (imageIds.length ? '[No selectable text found; this slide contains embedded visual material.]' : '[No selectable text found on this slide.]');
    output.push({ pageNumber: number, citationLabel: `Slide ${number}`, title, tables, hasImages: imageIds.length > 0, text, normalizedText:normalizeText(text), images });
  }
  return output;
}

export async function extractXlsxSheets(input: Uint8Array): Promise<ExtractedDocumentPage[]> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(input); } catch { throw new Error('This spreadsheet is damaged or is not a valid XLSX archive.'); }
  const workbook = zip.files['xl/workbook.xml'];
  const relationships = zip.files['xl/_rels/workbook.xml.rels'];
  if (!workbook || !relationships) throw new Error('This XLSX file is missing its workbook index.');
  const workbookXml = await workbook.async('string');
  const relXml = await relationships.async('string');
  const rels = new Map<string,string>();
  for (const match of relXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
    const id = attr(match[1], 'Id'), target = attr(match[1], 'Target');
    if (id && target) rels.set(id, resolvePackagePath('xl', target));
  }
  const shared: string[] = [];
  if (zip.files['xl/sharedStrings.xml']) {
    const sharedXml = await zip.files['xl/sharedStrings.xml'].async('string');
    for (const match of sharedXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi)) {
      shared.push(Array.from(match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi), ([, text]) => decodeXml(text)).join(''));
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
        let text = type === 's' && value ? (shared[Number(value)] || '') : inline ? Array.from(inline.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi), ([, v]) => decodeXml(v)).join('') : value ? decodeXml(value) : '';
        if (formula) text += ` (formula: ${decodeXml(formula)})`;
        if (text.trim()) cells.push(`${address}: ${text.trim()}`);
      }
      if (cells.length) rows.push(`Row ${rowNumber}: ${cells.join(' | ')}`);
    }
    const text=rows.join('\n') || '[No non-empty cells found on this sheet.]';
    sheets.push({ pageNumber: sheets.length + 1, citationLabel: `Sheet ${sheetName}`, title: sheetName, text, normalizedText:normalizeText(text) });
  }
  if (!sheets.length) throw new Error('This spreadsheet has no readable worksheets.');
  return sheets;
}

export async function extractPdfPages(input: Uint8Array): Promise<ExtractedDocumentPage[]> {
  const mod: any = await import('pdf-parse');
  if (!mod.PDFParse) throw new Error('Page-aware PDF text extraction is unavailable.');
  const parser = new mod.PDFParse({ data: input });
  try {
    const result = await parser.getText();
    return (result.pages || []).map((page: { num: number; text: string }) => { const text=page.text || '[No selectable text found on this page.]'; return { pageNumber: page.num, citationLabel: `Page ${page.num}`, text, normalizedText:normalizeText(text) }; });
  } finally { await parser.destroy?.(); }
}
