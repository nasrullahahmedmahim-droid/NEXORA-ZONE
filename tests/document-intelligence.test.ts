import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { DocumentItem } from '../src/types';
import { documentFollowUps, retrieveDocumentPassages } from '../src/services/documentContext';
import { newTutorSessionId, readTutorSession, readTutorSessions, tutorSessionKey, writeTutorSession } from '../src/services/aiTutorSession';
import { extractPptxSlides, extractXlsxSheets, isLikelyScannedPdfPage } from '../src/services/documentExtractors';
import { visibleAssistantText } from '../src/services/aiStream';
import { assessDocumentPageQuality, isMeaningfulVisualTranscript } from '../src/server/documentIntelligence';

const deck: DocumentItem = { id:'d1', name:'Algorithms.pptx', type:'pptx', size:100, pageCount:5, uploadedAt:'now', extractedText:'',
  pages:[1,2,3,4,5].map((n) => ({ pageNumber:n, citationLabel:`Slide ${n}`, title:n===5?'Dynamic Programming':'Topic '+n, text:n===5?'Bellman-Ford relaxes edges to find shortest paths.':'Important concept '+n+' and its example.' })) };

test('vague follow-ups retain a useful active-document passage', () => {
  assert.ok(retrieveDocumentPassages([deck], 'explain this').length > 0);
  assert.ok(retrieveDocumentPassages([deck], "what's inside the slide?").length > 0);
});
test('chapter-by-chapter requests can recover readable docs after a keyword miss', () => {
  const query = 'Teach this upload one chapter at a time in simple language';
  assert.equal(retrieveDocumentPassages([deck], query, 20).length, 0);
  const fallback = retrieveDocumentPassages([deck], 'summarize the entire document', 10);
  assert.equal(fallback.length, 5);
  assert.ok(fallback.some((passage) => passage.text.includes('Bellman-Ford')));
});
test('sum up samples the beginning, middle, and end of a deck', () => {
  const refs = retrieveDocumentPassages([deck], 'sum up', 3).map((passage) => passage.pageNumber);
  assert.deepEqual(refs, [1,3,5]);
});
test('explicit slide question returns the requested slide and preserves its citation', () => {
  const passages = retrieveDocumentPassages([deck], 'explain slide 5');
  assert.ok(passages.some((passage) => passage.pageNumber === 5 && passage.citation.includes('Slide 5')));
});
test('specific unsupported request stays unmatched', () => {
  assert.deepEqual(retrieveDocumentPassages([deck], 'photosynthesis chlorophyll'), []);
});
test('assignment requests return contiguous source pages instead of keyword-only snippets', () => {
  const passages = retrieveDocumentPassages([deck], 'Solve all part 1 maths', 6);
  assert.deepEqual(passages.map((passage) => passage.pageNumber), [1,2,3,4,5]);
});
test('question-number follow-ups find the actual numbered problems and their citations', () => {
  const source: DocumentItem = { ...deck, pages: [
    { pageNumber: 1, citationLabel: 'Page 1', text: 'Problems:\n1. Solve x + 1 = 3.\n2. Integrate x.\n3. Solve y\' + y = 0.' },
    { pageNumber: 2, citationLabel: 'Page 2', text: 'Higher order:\n1. Find roots.\n3. Solve y\'\' + y = 0.' }
  ] };
  const passages = retrieveDocumentPassages([source], 'Explain question 3');
  assert.deepEqual(passages.map((passage) => passage.pageNumber), [1,2]);
  assert.ok(passages.every((passage) => passage.citation.includes('Page')));
});
test('suggestions include the active document name and actual heading', () => {
  const followUps = documentFollowUps([deck]).join(' ');
  assert.match(followUps, /Algorithms\.pptx/);
  assert.match(followUps, /Dynamic Programming/);
});
test('tutor session references remain account-scoped and image data is not persisted', () => {
  const values = new Map<string,string>();
  const store = { getItem:(key:string) => values.get(key) ?? null, setItem:(key:string,value:string) => { values.set(key,value); } };
  const session = { id:newTutorSessionId(), documentIds:['d1'], messages:[{ id:'m1', role:'user' as const, content:'summarize', timestamp:'now', imagePreview:'data:private' }] };
  writeTutorSession(store, 'alice', session);
  const loaded = readTutorSession(store, 'alice');
  assert.deepEqual(loaded.documentIds, ['d1']);
  assert.equal((loaded.messages[0] as any).imagePreview, undefined);
  assert.equal(readTutorSession(store, 'bob').messages.length, 0);
  assert.ok(tutorSessionKey('alice').includes('alice'));
});

test('tutor preserves and reopens multiple conversations with titles and ordering', () => {
  const values = new Map<string,string>();
  const store = { getItem:(key:string) => values.get(key) ?? null, setItem:(key:string,value:string) => { values.set(key,value); } };
  const first = { id:'chat-1', title:'Pointers', updatedAt:'2026-01-01T00:00:00.000Z', documentIds:[], messages:[{ id:'u1', role:'user' as const, content:'Explain pointers', timestamp:'now' }] };
  const second = { id:'chat-2', title:'Binary search', updatedAt:'2026-01-02T00:00:00.000Z', documentIds:[], messages:[{ id:'u2', role:'user' as const, content:'Explain binary search', timestamp:'now' }] };
  writeTutorSession(store, 'alice', first);
  writeTutorSession(store, 'alice', second);
  const reopened = readTutorSessions(store, 'alice');
  assert.deepEqual(reopened.map((session) => session.id), ['chat-2','chat-1']);
  assert.equal(readTutorSession(store, 'alice').messages[0].content, 'Explain binary search');
  assert.equal(readTutorSessions(store, 'bob').length, 0);
});

test('tutor migrates the legacy single-conversation key without losing messages', () => {
  const values = new Map<string,string>();
  const legacy = { id:'legacy-chat', documentIds:['d1'], messages:[{ id:'old1', role:'user', content:'Continue my old chat', timestamp:'yesterday' }] };
  values.set('nexora_ai_tutor_session_alice', JSON.stringify(legacy));
  const store = { getItem:(key:string) => values.get(key) ?? null, setItem:(key:string,value:string) => { values.set(key,value); } };
  const migrated = readTutorSessions(store, 'alice');
  assert.equal(migrated[0].id, 'legacy-chat');
  assert.equal(migrated[0].messages[0].content, 'Continue my old chat');
  writeTutorSession(store, 'alice', { ...migrated[0], messages:[...migrated[0].messages, { id:'new1', role:'model', content:'Welcome back', timestamp:'today' }] });
  assert.equal(readTutorSession(store, 'alice').messages.length, 2);
});

test('PPTX extraction preserves slide order, empty slides, tables, notes, and image metadata', async () => {
  const zip = new JSZip();
  const rels = (rels:string) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`;
  const slide = (paras:string) => `<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>${paras}</p:spTree></p:cSld></p:sld>`;
  zip.file('ppt/slides/slide10.xml', slide('<a:p><a:r><a:t>Ten</a:t></a:r></a:p>'));
  zip.file('ppt/slides/slide2.xml', slide('<a:p><a:r><a:t>Slide &amp; Two</a:t></a:r></a:p><a:tbl><a:tr><a:tc><a:p><a:r><a:t>Header</a:t></a:r></a:p></a:tc><a:tc><a:p><a:r><a:t>Value</a:t></a:r></a:p></a:tc></a:tr></a:tbl><p:sp><p:txBody><a:p><a:r><a:t>Notes text</a:t></a:r></a:p></p:txBody></p:sp><a:blip r:embed="rId1"/>'));
  zip.file('ppt/slides/slide5.xml', slide(''));
  zip.file('ppt/slides/_rels/slide2.xml.rels', rels('<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/pic.png"/><Relationship Id="rNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide2.xml"/>'));
  zip.file('ppt/notesSlides/notesSlide2.xml', '<p:notes xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Presenter cue</a:t></a:r></a:p></p:notes>');
  zip.file('ppt/media/pic.png', new Uint8Array([1,2,3]));
  const slides = await extractPptxSlides(await zip.generateAsync({type:'uint8array'}));
  assert.deepEqual(slides.map((s) => s.pageNumber), [1,2,3]);
  assert.match(slides[0].text, /Slide & Two/);
  assert.match(slides[0].text, /Header \| Value/);
  assert.match(slides[0].text, /Presenter cue/);
  assert.equal(slides[0].images.length, 1);
  assert.match(slides[1].text, /No selectable text/);
});


test('PPTX uses the visible presentation order after slides have been rearranged', async () => {
  const zip = new JSZip();
  zip.file('ppt/presentation.xml', '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="1" r:id="rId10"/><p:sldId id="2" r:id="rId2"/></p:sldIdLst></p:presentation>');
  zip.file('ppt/_rels/presentation.xml.rels', '<Relationships><Relationship Id="rId10" Target="slides/slide10.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>');
  const slide = (title:string) => `<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:sld>`;
  zip.file('ppt/slides/slide2.xml', slide('Second visible slide'));
  zip.file('ppt/slides/slide10.xml', slide('First visible slide'));
  const slides = await extractPptxSlides(await zip.generateAsync({type:'uint8array'}));
  assert.deepEqual(slides.map((item) => [item.pageNumber, item.title]), [[1,'First visible slide'],[2,'Second visible slide']]);
});

test('corrupted PPTX files produce a clear extraction error', async () => {
  await assert.rejects(() => extractPptxSlides(new Uint8Array([1,2,3,4])), /damaged|valid PPTX/i);
});

test('XLSX extraction retains sheet names, cell addresses, and formulas', async () => {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="Marks" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/sharedStrings.xml', '<sst><si><t>Student</t></si></sst>');
  zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>88</v></c></row><row r="2"><c r="C2"><f>SUM(B1:B1)</f><v>88</v></c></row></sheetData></worksheet>');
  const sheets = await extractXlsxSheets(await zip.generateAsync({type:'uint8array'}));
  assert.equal(sheets[0].title, 'Marks');
  assert.match(sheets[0].text, /A1: Student/);
  assert.match(sheets[0].text, /formula: SUM\(B1:B1\)/);
});

test('reasoning-only OpenRouter chunks are not mistaken for a user-visible answer', () => {
  assert.equal(visibleAssistantText({ model:'nvidia/test', choices:[{ delta:{ reasoning:'Let me think' } }] }), '');
  assert.equal(visibleAssistantText({ choices:[{ delta:{ content:'The ' } }] }), 'The ');
  assert.equal(visibleAssistantText({ choices:[{ message:{ content:[{type:'text',text:'answer'}] } }] }), 'answer');
});

test('page quality scoring flags repeated watermark lines and damaged characters', () => {
  const watermark = assessDocumentPageQuality({ text: 'NEXORA watermark\nNEXORA watermark\nNEXORA watermark\n\uFFFD', extractionConfidence: 0.2 });
  const readable = assessDocumentPageQuality({ text: 'A complete page with distinct paragraphs and academic material.\nDefinitions introduce the topic.\nAn example applies the rule.\nA final equation confirms the result.', extractionConfidence: 0.95 });
  assert.ok(watermark.score < readable.score);
  assert.ok(watermark.warnings.some((warning) => warning.includes('Repeated lines')));
  assert.ok(watermark.warnings.some((warning) => warning.includes('Replacement characters')));
});

test('scanned-page validation rejects short watermark text as complete OCR', () => {
  assert.equal(isMeaningfulVisualTranscript('DIU watermark 2026 page footer'), false);
  assert.equal(isLikelyScannedPdfPage('ourdiu.com | Shared by Kazi Shajidul Islam Sobuj\nDIUQBank trace ourdiu-submission-325'), true);
  assert.equal(isMeaningfulVisualTranscript('Discrete Mathematics Final Examination Question 1. Let G be a simple graph with vertices A, B, C, and D. Determine its adjacency matrix and prove the stated property.'), true);
});
