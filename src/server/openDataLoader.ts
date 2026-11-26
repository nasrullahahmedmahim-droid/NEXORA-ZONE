import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildArgs } from '@opendataloader/pdf';
import type { ExtractedDocumentPage } from '../services/documentExtractors';

type JsonNode = Record<string, any>;
type OpenDataLoaderDocument = { 'number of pages'?: number; title?: string; kids?: JsonNode[] };
const require = createRequire(import.meta.url);
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PAGES = 120;
const MAX_JSON_BYTES = 32 * 1024 * 1024;
let conversionTail: Promise<void> = Promise.resolve();
let queuedConversions = 0;

function readBox(value: unknown): [number, number, number, number] | undefined {
  if (Array.isArray(value) && value.length >= 4 && value.slice(0, 4).every(Number.isFinite)) {
    return value.slice(0, 4) as [number, number, number, number];
  }
  if (value && typeof value === 'object') {
    const box = value as Record<string, unknown>;
    const coords = [box.left ?? box.x0, box.bottom ?? box.y0, box.right ?? box.x1, box.top ?? box.y1];
    if (coords.every((item) => typeof item === 'number' && Number.isFinite(item))) return coords as [number, number, number, number];
  }
  return undefined;
}

function cellText(cell: JsonNode): string {
  const direct = typeof cell.content === 'string' ? cell.content : '';
  const nested = Array.isArray(cell.kids) ? cell.kids.map((child: JsonNode) => cellText(child)).filter(Boolean).join(' ') : '';
  return (direct || nested).replace(/\s+/g, ' ').trim();
}

function tableMarkdown(node: JsonNode): string {
  const rows = Array.isArray(node.rows) ? node.rows : [];
  const cells = rows.map((row: JsonNode) => (Array.isArray(row.cells) ? row.cells : []).map(cellText));
  const width = Math.max(0, ...cells.map((row: string[]) => row.length));
  if (!width) return '';
  const normalized = cells.map((row: string[]) => Array.from({ length: width }, (_, index) => row[index] || ''));
  const escape = (text: string) => text.replace(/\|/g, '\\|').replace(/[\r\n]+/g, '<br>');
  const first = `| ${normalized[0].map(escape).join(' | ')} |`;
  const separator = `| ${normalized[0].map(() => '---').join(' | ')} |`;
  return [first, separator, ...normalized.slice(1).map((row: string[]) => `| ${row.map(escape).join(' | ')} |`)].join('\n');
}

/** Maps the repository's JSON schema into NEXORA's page-aware extraction model. */
export function normalizeOpenDataLoaderJson(jsonText: string, selectedPages?: number[]): ExtractedDocumentPage[] {
  if (jsonText.length > MAX_JSON_BYTES) throw new Error('OpenDataLoader result exceeded its size limit.');
  let root: OpenDataLoaderDocument;
  try { root = JSON.parse(jsonText) as OpenDataLoaderDocument; }
  catch { throw new Error('OpenDataLoader returned invalid JSON.'); }
  if (!root || !Array.isArray(root.kids)) throw new Error('OpenDataLoader JSON has no document element list.');
  const declaredPages = Number(root['number of pages']);
  const maxPage = Number.isInteger(declaredPages) && declaredPages > 0 ? Math.min(declaredPages, MAX_PAGES) : MAX_PAGES;
  const allowed = selectedPages ? new Set(selectedPages) : undefined;
  const output = new Map<number, ExtractedDocumentPage>();
  const ensurePage = (pageNumber: number) => {
    if (pageNumber < 1 || pageNumber > maxPage || (allowed && !allowed.has(pageNumber))) return undefined;
    let page = output.get(pageNumber);
    if (!page) {
      page = { pageNumber, title: typeof root.title === 'string' ? root.title.slice(0, 180) : undefined, text: '', normalizedText: '', tables: [], spatialElements: [], extractionStatus: 'partial' };
      output.set(pageNumber, page);
    }
    return page;
  };
  const visit = (node: JsonNode, inheritedPage?: number) => {
    if (!node || typeof node !== 'object') return;
    const pageNumber = Number(node['page number'] ?? inheritedPage);
    const page = Number.isInteger(pageNumber) ? ensurePage(pageNumber) : undefined;
    const type = String(node.type || 'content').toLocaleLowerCase();
    if (page) {
      const content = typeof node.content === 'string' ? node.content.replace(/\s+/g, ' ').trim() : '';
      const box = readBox(node['bounding box']);
      const id = Number.isInteger(node.id) ? node.id as number : undefined;
      const headingLevel = Number.isInteger(node['heading level']) ? node['heading level'] as number : undefined;
      const linkedContentId = Number.isInteger(node['linked content id']) ? node['linked content id'] as number : undefined;
      page.spatialElements!.push({ id, type, boundingBox: box, content: content || undefined, headingLevel, linkedContentId });
      if (type === 'image' || type === 'figure') page.hasImages = true;
      if (type === 'table') {
        const markdown = tableMarkdown(node);
        if (markdown) {
          page.tables!.push(markdown);
          page.text += `${page.text ? '\n\n' : ''}Table:\n${markdown}`;
        }
      } else if (content) {
        const formatted = type === 'heading' ? `${'#'.repeat(Math.max(1, Math.min(6, headingLevel || 2)))} ${content}` : content;
        page.text += `${page.text ? '\n' : ''}${formatted}`;
        if (type === 'heading' && !page.title) page.title = content.slice(0, 180);
      }
    }
    if (type === 'table') return;
    const children = [
      ...(Array.isArray(node.kids) ? node.kids : []),
      ...(Array.isArray(node['list items']) ? node['list items'] : [])
    ];
    for (const child of children) visit(child, Number.isInteger(pageNumber) ? pageNumber : inheritedPage);
  };
  for (const node of root.kids) visit(node);
  const pageNumbers = selectedPages || Array.from({ length: maxPage }, (_, index) => index + 1);
  return pageNumbers.filter((page) => page >= 1 && page <= maxPage).map((pageNumber) => {
    const page = ensurePage(pageNumber) || { pageNumber, text: '', tables: [], spatialElements: [], extractionStatus: 'failed' as const };
    page.text = page.text.trim();
    page.normalizedText = page.text;
    if (!page.text && page.hasImages) page.extractionStatus = 'partial';
    else if (page.text) page.extractionStatus = 'complete';
    else page.extractionStatus = 'failed';
    page.citationLabel = `Page ${pageNumber}`;
    return page;
  });
}

async function acquireConversionSlot(): Promise<() => void> {
  if (queuedConversions >= 2) throw new Error('The spatial PDF parser queue is full. Retry document processing shortly.');
  queuedConversions += 1;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  const previous = conversionTail;
  conversionTail = previous.then(() => ready, () => ready);
  await previous;
  queuedConversions -= 1;
  return release;
}

function runJava(jarPath: string, inputPath: string, outputDir: string, pages?: number[]): Promise<void> {
  const java = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
    : 'java';
  const options = {
    outputDir,
    format: 'json',
    quiet: true,
    tableMethod: 'cluster',
    readingOrder: 'xycut',
    imageOutput: 'off',
    threads: '1',
    pages: pages?.length ? pages.join(',') : undefined
  };
  const args = ['-Djava.awt.headless=true', '-jar', jarPath, inputPath, ...buildArgs(options)];
  return new Promise((resolve, reject) => {
    const child = spawn(java, args, { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let finished = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    child.stderr?.on('data', (chunk: Buffer) => { if (stderr.length < 12_000) stderr += chunk.toString('utf8').slice(0, 12_000 - stderr.length); });
    child.once('error', (error) => finish(error.message.includes('ENOENT')
      ? new Error('OpenDataLoader requires Java 11 or newer on PATH (or JAVA_HOME).')
      : new Error('OpenDataLoader could not start its Java parser.')));
    child.once('close', (code) => finish(timedOut
      ? new Error('OpenDataLoader exceeded its 90 second processing limit.')
      : code === 0 ? undefined : new Error(`OpenDataLoader exited with code ${code ?? 'unknown'}${stderr ? `: ${stderr.slice(0, 1000)}` : ''}`)));
    timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
      setTimeout(() => finish(new Error('OpenDataLoader exceeded its 90 second processing limit.')), 3_000).unref();
    }, 90_000);
  });
}

/** Spatial extraction fallback, disabled unless an operator provisions Java and opts in. */
export async function extractOpenDataLoaderPdf(buffer: Buffer, pages?: number[]): Promise<ExtractedDocumentPage[]> {
  if (process.env.OPEN_DATALOADER_ENABLED !== 'true') throw new Error('OpenDataLoader is disabled; set OPEN_DATALOADER_ENABLED=true only where Java 11+ is installed.');
  if (!buffer.length || buffer.length > MAX_PDF_BYTES) throw new Error('OpenDataLoader input must be a PDF no larger than 25 MB.');
  if (pages?.some((page) => !Number.isInteger(page) || page < 1 || page > MAX_PAGES)) throw new Error('OpenDataLoader page selection is outside its processing limit.');
  const release = await acquireConversionSlot();
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nexora-odl-'));
  try {
    const inputPath = path.join(directory, 'input.pdf');
    const outputDir = path.join(directory, 'output');
    const fs = await import('node:fs/promises');
    await fs.mkdir(outputDir);
    await writeFile(inputPath, buffer, { flag: 'wx', mode: 0o600 });
    const packageEntry = require.resolve('@opendataloader/pdf');
    const jarPath = path.resolve(path.dirname(packageEntry), '..', 'lib', 'opendataloader-pdf-cli.jar');
    await runJava(jarPath, inputPath, outputDir, pages);
    const files = await readdir(outputDir);
    const jsonFile = files.find((file) => file.toLocaleLowerCase().endsWith('.json'));
    if (!jsonFile) throw new Error('OpenDataLoader completed without a JSON document result.');
    const resultPath = path.join(outputDir, jsonFile);
    const stats = await fs.stat(resultPath);
    if (stats.size > MAX_JSON_BYTES) throw new Error('OpenDataLoader result exceeded its size limit.');
    return normalizeOpenDataLoaderJson(await readFile(resultPath, 'utf8'), pages);
  } finally {
    await rm(directory, { recursive: true, force: true });
    release();
  }
}
