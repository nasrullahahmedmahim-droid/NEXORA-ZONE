import { DocumentItem, DocumentPage } from '../types';

export type ExplanationDepth = 'quick' | 'normal' | 'detailed' | 'deep' | 'complete' | 'exam' | 'critical';
export type PageCoverageStatus = 'pending' | 'complete' | 'unavailable';
export interface WalkthroughPage { pageNumber:number; citationLabel:string; title?:string; status:PageCoverageStatus; answer?:string; citations:string[]; note?:string }
export interface DocumentWalkthrough { documentId:string; ownerId:string; depth:ExplanationDepth; startedAt:string; updatedAt:string; pages:WalkthroughPage[] }
export interface PageExplanation { answer:string; citations:string[] }
export interface DocumentOutlineEntry { pageNumber:number; citationLabel:string; heading:string; hasTables:boolean; hasFormula:boolean; hasVisualContent:boolean; hasReadableText:boolean }
const STORAGE_PREFIX='nexora_document_walkthrough_v1';
export const WALKTHROUGH_BATCH_SIZE=5;
const keyFor=(ownerId:string,documentId:string)=>`${STORAGE_PREFIX}:${encodeURIComponent(ownerId)}:${encodeURIComponent(documentId)}`;

export function isCompleteDocumentRequest(query:string):boolean {
  return /\b(?:explain|teach|walk\s*through|go through|cover)\b.{0,40}\b(?:whole|entire|complete|every|all)\b.{0,30}\b(?:document|file|pdf|chapter|slides?|pages?)\b|\b(?:complete|entire|whole)\s+(?:walk\s*through|walkthrough|explanation)\s+of\s+(?:the\s+)?(?:document|file|pdf|chapter|presentation)\b|\b(?:each|every)\s+(?:page|slide)\b/i.test(query);
}
export function readDocumentWalkthrough(storage:Pick<Storage,'getItem'>,ownerId:string,documentId:string):DocumentWalkthrough|undefined {
  try { const raw=storage.getItem(keyFor(ownerId,documentId)); if(!raw)return undefined; const value=JSON.parse(raw) as DocumentWalkthrough;
    return value.documentId===documentId&&value.ownerId===ownerId&&Array.isArray(value.pages)?value:undefined; } catch { return undefined; }
}
export function writeDocumentWalkthrough(storage:Pick<Storage,'setItem'>,record:DocumentWalkthrough):void {
  storage.setItem(keyFor(record.ownerId,record.documentId),JSON.stringify({...record,updatedAt:new Date().toISOString()}));
}
function citationLabel(page:DocumentPage,doc:DocumentItem):string { return page.citationLabel||`${/\.pptx?$/i.test(doc.name)?'Slide':'Page'} ${page.pageNumber}`; }
/** A transparent structural outline based only on extracted headings and page metadata. */
export function buildDocumentOutline(doc:DocumentItem):DocumentOutlineEntry[] {
  const pages=doc.pages?.length?doc.pages:[{pageNumber:1,citationLabel:'Extracted text',title:doc.name,text:doc.extractedText||''}];
  return pages.map(page=>{
    const text=page.text||'';
    const headingLine=text.split(/\r?\n/).map(line=>line.trim()).find(line=>/^#{1,6}\s+\S/.test(line)||(/^[^.!?]{3,90}$/.test(line)&&line===line.toLocaleUpperCase()&&/[A-Z]/.test(line)))?.replace(/^#{1,6}\s+/,'');
    return {pageNumber:page.pageNumber,citationLabel:citationLabel(page,doc),heading:page.title||headingLine||`Untitled ${/\.pptx?$/i.test(doc.name)?'slide':'page'} ${page.pageNumber}`,
      hasTables:Boolean(page.tables?.length)||/\btable\s+\d+|\|.+\|/i.test(text),hasFormula:Boolean(page.formulas?.length)||/[=∑∫√≤≥≠±]|\\\(/.test(text),
      hasVisualContent:Boolean((page as DocumentPage & {hasImages?:boolean;images?:unknown[]}).hasImages||(page as DocumentPage & {images?:unknown[]}).images?.length),
      hasReadableText:Boolean(text.trim()&&!/\[No selectable text found/i.test(text.trim()))};
  });
}
function newRecord(doc:DocumentItem,ownerId:string,depth:ExplanationDepth):DocumentWalkthrough {
  const pages=doc.pages?.length?doc.pages:[{pageNumber:1,citationLabel:'Extracted text',text:doc.extractedText||''}]; const timestamp=new Date().toISOString();
  return {documentId:doc.id,ownerId,depth,startedAt:timestamp,updatedAt:timestamp,pages:pages.map(page=>({pageNumber:page.pageNumber,citationLabel:citationLabel(page,doc),title:page.title,status:'pending',citations:[]}))};
}
/** Process at most five pages per call and persist after each page for safe continuation. */
export async function continueDocumentWalkthrough(input:{storage:Pick<Storage,'getItem'|'setItem'>;doc:DocumentItem;ownerId:string;depth:ExplanationDepth;explainPage:(page:DocumentPage,position:number,total:number)=>Promise<PageExplanation>;onProgress?:(message:string)=>void;batchSize?:number}):Promise<DocumentWalkthrough> {
  const {storage,doc,ownerId,depth}=input; const sourcePages:DocumentPage[]=doc.pages?.length?doc.pages:[{pageNumber:1,citationLabel:'Extracted text',text:doc.extractedText||''}];
  let record=readDocumentWalkthrough(storage,ownerId,doc.id); if(!record||record.pages.length!==sourcePages.length)record=newRecord(doc,ownerId,depth); record.depth=depth;
  let handled=0;
  for(let index=0;index<sourcePages.length&&handled<(input.batchSize??WALKTHROUGH_BATCH_SIZE);index++){
    const page=sourcePages[index],coverage=record.pages[index]; if(coverage.status!=='pending')continue; handled++;
    if(!page.text?.trim()||/\[No selectable text found/i.test(page.text.trim())){coverage.status='unavailable';coverage.note='No readable page text was extracted; review the original page or rerun OCR.';}
    else { input.onProgress?.(`Explaining ${coverage.citationLabel} (${index+1} of ${sourcePages.length})…`);
      try { const result=await input.explainPage(page,index+1,sourcePages.length);coverage.answer=result.answer;coverage.citations=result.citations;coverage.status='complete'; }
      catch(error){input.onProgress?.(`Stopped at ${coverage.citationLabel}; completed pages are saved and can be resumed.`);throw error;}
    }
    record.updatedAt=new Date().toISOString();writeDocumentWalkthrough(storage,record);
  }
  input.onProgress?.(record.pages.every(page=>page.status!=='pending')
    ? `Walkthrough coverage complete: ${record.pages.filter(page=>page.status==='complete').length}/${record.pages.length} pages explained; ${record.pages.filter(page=>page.status==='unavailable').length} need OCR or review.`
    : `Saved progress through ${record.pages.filter(page=>page.status!=='pending').length}/${record.pages.length} pages. Continue for the next section.`);
  return record;
}
