import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, BookOpen, Bot, Download, Highlighter, Layers, MessageSquareText, Sparkles } from 'lucide-react';
import type { DocumentItem } from '../../types';
import { apiService } from '../../services/api';
import { getStudyAiContext } from '../../services/studyAiContext';
import { storageService } from '../../services/storage';
import { buildDocumentOutline } from '../../services/documentWalkthrough';
import { addBookNoteAnnotation, addBookNoteBookmark, bookNoteDocumentVersion, BookNoteAnnotation, BookNoteColor, BookNoteState, readBookNoteState, removeBookNoteItem, renderBookNoteHighlights, updateBookNoteAnnotation, updateBookNoteProgress, writeBookNoteState } from '../../services/bookNote';
import { learningIntelligence } from '../../services/learningIntelligence';
import { isNaliFeatureEnabled } from '../../services/naliIntegrations';

interface Props {
  document: DocumentItem; ownerId: string; pageNumber: number; zoom: number; sourceUrl: string; readerMode: 'view' | 'parse';
  onPageChange: (page: number) => void; onZoomChange: (zoom: number) => void; onReaderModeChange: (mode: 'view' | 'parse') => void;
  onAskAi: (prompt: string, boundaryPage?: number) => void; onReadingBoundaryChange: (page?: number) => void;
}
const colorStyles: Record<BookNoteColor, string> = { yellow: 'bg-yellow-200/80', blue: 'bg-sky-200/80', green: 'bg-emerald-200/80', pink: 'bg-pink-200/80' };
const emptySelection = { text: '', startOffset: 0, endOffset: 0 };

export const BookNoteReader: React.FC<Props> = ({ document: doc, ownerId, pageNumber, zoom, sourceUrl, readerMode, onPageChange, onZoomChange, onReaderModeChange, onAskAi, onReadingBoundaryChange }) => {
  const pageCount = Math.max(1, doc.pageCount || doc.pages?.length || 1);
  const page = doc.pages?.find((item) => item.pageNumber === pageNumber) || doc.pages?.[pageNumber - 1];
  const pageText = page?.text || '';
  const citation = page?.citationLabel || `${/pptx?$/i.test(doc.name) ? 'Slide' : 'Page'} ${pageNumber}`;
  const version = bookNoteDocumentVersion(doc);
  const [bookState, setBookState] = useState<BookNoteState>(() => readBookNoteState(window.localStorage, ownerId, doc));
  const [selection, setSelection] = useState(emptySelection);
  const [noteDraft, setNoteDraft] = useState('');
  const [color, setColor] = useState<BookNoteColor>('yellow');
  const [editingId, setEditingId] = useState('');
  const [editingText, setEditingText] = useState('');
  const [flashcardBusy, setFlashcardBusy] = useState(false);
  const [conceptBusy, setConceptBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const visitStartedAt = useRef(Date.now());
  const outline = useMemo(() => buildDocumentOutline(doc), [doc]);
  const currentAnnotations = bookState.annotations.filter((item) => item.pageNumber === pageNumber);
  const currentBookmarks = bookState.bookmarks.filter((item) => item.pageNumber === pageNumber && item.documentVersion === version);
  const annotationSegments = renderBookNoteHighlights(pageText, bookState.annotations, pageNumber, version);
  const boundary = bookState.boundaryEnabled ? bookState.boundaryPage : undefined;

  useEffect(() => {
    setBookState(readBookNoteState(window.localStorage, ownerId, doc));
    setSelection(emptySelection); setError(''); setMessage('');
  }, [ownerId, doc.id, version]);
  useEffect(() => {
    setBookState((current) => ({ ...current, ...updateBookNoteProgress(current, pageNumber, pageCount) }));
    visitStartedAt.current = Date.now();
    return () => {
      const elapsed = Math.floor((Date.now() - visitStartedAt.current) / 1000);
      if (elapsed >= 3) {
        setBookState((current) => updateBookNoteProgress(current, pageNumber, pageCount, elapsed));
        if (isNaliFeatureEnabled('booknote_signals')) learningIntelligence.recordEvent({ studentId: ownerId, eventType: 'document_studied', module: 'booknote', relatedResourceId: doc.id, idempotencyKey: `booknote:${doc.id}:${version}:${pageNumber}:${Math.floor(visitStartedAt.current / 1000)}`, metadata: { pageNumber, durationSeconds: elapsed, citation } });
      }
    };
  }, [doc.id, pageCount, pageNumber, ownerId, version, citation]);
  useEffect(() => { writeBookNoteState(window.localStorage, ownerId, bookState); }, [ownerId, bookState]);
  useEffect(() => { onReadingBoundaryChange(boundary); }, [boundary, onReadingBoundaryChange]);

  const captureSelection = (event: React.MouseEvent<HTMLDivElement>) => {
    const root = event.currentTarget.querySelector('[data-booknote-text]');
    const current = window.getSelection();
    if (!root || !current || !current.rangeCount || !current.toString().trim() || !root.contains(current.anchorNode)) { setSelection(emptySelection); return; }
    const range = current.getRangeAt(0);
    const start = range.cloneRange(); start.selectNodeContents(root); start.setEnd(range.startContainer, range.startOffset);
    const end = range.cloneRange(); end.selectNodeContents(root); end.setEnd(range.endContainer, range.endOffset);
    const startOffset = start.toString().length;
    const endOffset = end.toString().length;
    setSelection({ text: current.toString(), startOffset, endOffset });
  };
  const addAnnotation = (kind: 'highlight' | 'note') => {
    try {
      setBookState((current) => addBookNoteAnnotation(current, { kind, pageNumber, citation, quote: selection.text, note: noteDraft.trim(), color, startOffset: selection.text ? selection.startOffset : 0, endOffset: selection.text ? selection.endOffset : 0 }));
      setSelection(emptySelection); setNoteDraft(''); setError(''); setMessage(kind === 'highlight' ? 'Passage highlighted.' : 'Note saved.'); window.getSelection()?.removeAllRanges();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save this annotation.'); }
  };
  const askSelection = () => {
    if (!selection.text) return;
    onAskAi(`Explain this selected passage from "${doc.name}" (${citation}). Ground your answer in the attached document and cite exact source locations. Selected passage:\n\n${selection.text}`, boundary);
  };
  const flashcards = async () => {
    if (pageText.trim().length < 80) { setError('This page has too little readable text to make reliable flashcards. Review its extraction first.'); return; }
    setFlashcardBusy(true); setError(''); setMessage('');
    try {
      const generated = await apiService.generateFlashcards({ subject: getStudyAiContext(doc.name).course || doc.name, topic: page?.title || citation, count: 5, sourceText: pageText.slice(0, 16000), sourceDocumentId: doc.id, sourceReferences: [citation], deckName: `${doc.name} · ${citation}`, academicContext: getStudyAiContext(page?.title || doc.name) });
      const existing = storageService.getFlashcards();
      const cards = generated.map((card: any, index: number) => ({ id: `booknote_${doc.id}_${pageNumber}_${Date.now()}_${index}`, subject: getStudyAiContext(doc.name).course || doc.name, topic: page?.title || citation, front: String(card.front || '').slice(0, 1200), back: String(card.back || '').slice(0, 3000), difficulty: ['easy', 'medium', 'hard'].includes(card.difficulty) ? card.difficulty : 'medium', status: 'new' as const, repetitions: 0, sourceDocumentId: doc.id, deckName: `${doc.name} · ${citation}`, sourceReferences: [citation] })).filter((card: any) => card.front && card.back);
      storageService.saveFlashcards([...existing, ...cards]);
      setMessage(`${cards.length} source-linked cards added to your existing flashcard library.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create flashcards.'); }
    finally { setFlashcardBusy(false); }
  };
  const extractConcepts = async () => {
    if (pageText.trim().length < 80) { setError('This page has too little readable text for source-grounded concept extraction.'); return; }
    setConceptBusy(true); setError(''); setMessage('');
    try {
      const result = await apiService.queryDocumentRag({ query: `Extract up to 8 important concepts, definitions, formulas, and prerequisites from ${citation}. Use only the supplied page text. Do not guess. Cite each concept with the exact page citation. Return a compact list.`, docId: doc.id, studentId: ownerId, docTitle: doc.name, targetPage: pageNumber, pages: [{ pageNumber, citationLabel: citation, title: page?.title, text: pageText.slice(0, 16000) }], selectedPageContent: pageText.slice(0, 16000), academicContext: getStudyAiContext(page?.title || doc.name) });
      const sourceCitation = result.sources.map((item) => item.citation || `Page ${item.pageNumber}`).join(', ') || citation;
      setBookState((current) => ({ ...current, conceptRecords: [...current.conceptRecords, { id: `concept_${doc.id}_${pageNumber}_${Date.now()}`, text: result.answer.slice(0, 12000), documentId: doc.id, documentVersion: version, citation: sourceCitation, createdAt: new Date().toISOString() }].slice(-200) }));
      setMessage('Source-linked concepts saved to this document’s BookNote.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not extract concepts.'); }
    finally { setConceptBusy(false); }
  };
  const exportNotes = () => {
    const lines = [`# BookNote — ${doc.name}`, '', `Reading progress: page ${bookState.highestPage} of ${pageCount} · ${Math.round(bookState.highestPage / pageCount * 100)}%`, '', '## Bookmarks', ...bookState.bookmarks.map((item) => `- ${item.citation}${item.label ? ` — ${item.label}` : ''}${item.documentVersion === version ? '' : ' (from an older document version)'}`), '', '## Highlights and notes', ...bookState.annotations.map((item) => `- **${item.citation}**${item.quote ? ` — “${item.quote.replaceAll('"', '\\"')}”` : ''}${item.note ? `\n  ${item.note}` : ''}${item.documentVersion === version ? '' : '\n  _Reference is from an older document version._'}`)];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }));
    const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = `${doc.name.replace(/\.[^.]+$/, '')}-booknote.md`; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const toggleBookmark = () => {
    setBookState((current) => currentBookmarks.length ? removeBookNoteItem(current, currentBookmarks[0].id) : addBookNoteBookmark(current, pageNumber, citation, page?.title || ''));
    setMessage(currentBookmarks.length ? 'Bookmark removed.' : 'Page bookmarked.');
  };
  const saveEdit = (id: string) => { setBookState((current) => updateBookNoteAnnotation(current, id, editingText)); setEditingId(''); setEditingText(''); };

  return <div className="mx-auto max-w-6xl p-3 sm:p-5">
    <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h2 className="truncate text-sm font-bold text-white">{doc.name}</h2><p className="text-[10px] text-slate-400">BookNote · {doc.type.toUpperCase()} · {pageCount} pages/sections</p></div>
      <div className="flex flex-wrap items-center gap-1">
        <button onClick={() => onZoomChange(Math.max(60, zoom - 10))} aria-label="Zoom out" className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300">−</button><span className="px-1 text-[10px] text-slate-400">{zoom}%</span><button onClick={() => onZoomChange(Math.min(180, zoom + 10))} aria-label="Zoom in" className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300">+</button>
        <button onClick={toggleBookmark} aria-label={currentBookmarks.length ? 'Remove bookmark' : 'Bookmark page'} className="ml-1 rounded-lg border border-slate-700 p-1.5 text-amber-300">{currentBookmarks.length ? <BookmarkCheck size={15}/> : <Bookmark size={15}/>}</button>
        <button onClick={exportNotes} className="rounded-lg border border-slate-700 p-1.5 text-slate-300" title="Export BookNote Markdown"><Download size={15}/></button>
      </div>
    </header>
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2">
      <label className="min-w-40 flex-1"><span className="sr-only">Jump to page or section</span><select aria-label="Document outline" value={pageNumber} onChange={(event) => onPageChange(Number(event.target.value))} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-xs text-white">{outline.map((item) => <option key={`${item.pageNumber}-${item.citationLabel}`} value={item.pageNumber}>{item.heading} · {item.citationLabel}</option>)}</select></label>
      <button disabled={pageNumber <= 1} onClick={() => onPageChange(pageNumber - 1)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:opacity-40">Previous</button><span className="text-xs text-slate-400">{pageNumber} / {pageCount}</span><button disabled={pageNumber >= pageCount} onClick={() => onPageChange(pageNumber + 1)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:opacity-40">Next</button>
      <button onClick={() => onAskAi(`Summarize ${citation} from "${doc.name}". Use only retrieved passages and cite them.`, boundary)} className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 px-3 py-2 text-xs text-cyan-100"><Bot size={13}/> Summarize section</button>
      <button disabled={flashcardBusy} onClick={() => void flashcards()} className="inline-flex items-center gap-1 rounded-lg border border-violet-500/30 px-3 py-2 text-xs text-violet-100 disabled:opacity-50"><Layers size={13}/>{flashcardBusy ? 'Making cards…' : 'Make flashcards'}</button>
      <button disabled={conceptBusy} onClick={() => void extractConcepts()} className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 px-3 py-2 text-xs text-emerald-100 disabled:opacity-50"><Sparkles size={13}/>{conceptBusy ? 'Extracting…' : 'Extract concepts'}</button>
    </div>
    <div className="mb-3 flex items-center justify-between gap-3"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-cyan-400" style={{ width: `${Math.min(100, Math.round(bookState.highestPage / pageCount * 100))}%` }}/></div><span className="shrink-0 text-[10px] text-slate-400">{Math.round(bookState.highestPage / pageCount * 100)}% · {bookState.readingSeconds ? `${Math.floor(bookState.readingSeconds / 60)} min` : 'reading time starts as you read'}</span></div>
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={bookState.boundaryEnabled} onChange={(event) => setBookState((current) => ({ ...current, boundaryEnabled: event.target.checked, boundaryPage: event.target.checked ? Math.min(pageNumber, current.boundaryPage || pageNumber) : current.boundaryPage }))}/> Limit AI to read-through progress</label>
      {bookState.boundaryEnabled && <label className="flex items-center gap-2 text-xs text-slate-300">AI cutoff page <input type="number" min={1} max={pageCount} value={bookState.boundaryPage} onChange={(event) => setBookState((current) => ({ ...current, boundaryPage: Math.max(1, Math.min(pageCount, Number(event.target.value) || 1)) }))} className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-white"/></label>}
      {bookState.boundaryEnabled && <span className="text-[10px] text-amber-200">Later pages are filtered before AI retrieval.</span>}
      {bookState.sourceChanged && <span role="status" className="text-[10px] text-amber-200">Document version changed. Older annotations are kept but not placed on the new text.</span>}
    </div>
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0">
        {readerMode === 'view' && sourceUrl && /pdf/i.test(`${doc.type} ${doc.mimeType || ''}`) && <iframe title={doc.name} src={`${sourceUrl}#page=${pageNumber}&zoom=${zoom}`} className="mb-3 h-[55vh] min-h-[340px] w-full rounded-xl border border-slate-700 bg-white"/>}
        {readerMode === 'view' && sourceUrl && /image|png|jpe?g|webp/i.test(`${doc.type} ${doc.mimeType || ''}`) && <div className="mb-3 grid min-h-[40vh] place-items-center overflow-auto rounded-xl border border-slate-700 bg-slate-950 p-3"><img src={sourceUrl} alt={doc.name} className="max-h-[55vh] max-w-full object-contain" style={{ transform: `scale(${zoom / 100})` }}/></div>}
        <div className="mb-2 flex gap-1"><button role="tab" aria-selected={readerMode === 'view'} onClick={() => onReaderModeChange('view')} className={`rounded-lg px-3 py-2 text-xs ${readerMode === 'view' ? 'bg-cyan-500/15 text-cyan-100' : 'text-slate-400'}`}>Original file</button><button role="tab" aria-selected={readerMode === 'parse'} onClick={() => onReaderModeChange('parse')} className={`rounded-lg px-3 py-2 text-xs ${readerMode === 'parse' ? 'bg-cyan-500/15 text-cyan-100' : 'text-slate-400'}`}>Selectable text</button><span className="self-center text-[10px] text-slate-500">Select a passage below to highlight, annotate, or ask AI.</span></div>
        <article onMouseUp={captureSelection} className="max-h-[65vh] min-h-[35vh] overflow-auto rounded-xl border border-slate-300 bg-white px-5 py-6 text-slate-900 sm:px-9" style={{ fontSize: `${Math.max(12, zoom * .14)}px` }}>
          <h3 className="mb-4 text-base font-bold">{page?.title || citation}</h3>{page?.visualSummary && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Visual note: {page.visualSummary}</p>}
          {pageText ? <div data-booknote-text className="whitespace-pre-wrap leading-7">{annotationSegments.map((part, index) => part.color ? <mark key={`${part.annotationId}-${index}`} className={`${colorStyles[part.color]} rounded px-0.5`} title="Saved BookNote highlight">{part.text}</mark> : <React.Fragment key={index}>{part.text}</React.Fragment>)}</div> : <p className="text-sm text-slate-500">No selectable text was extracted for this location. The original file may still contain readable visual content.</p>}
          {page?.tables?.map((table, index) => <pre key={index} className="my-4 overflow-x-auto whitespace-pre-wrap rounded bg-slate-100 p-3 text-xs">{typeof table === 'string' ? table : table.rows.map((row) => row.join(' | ')).join('\n')}</pre>)}
          {page?.formulas?.map((formula, index) => <pre key={`formula-${index}`} className="my-3 overflow-x-auto rounded bg-cyan-50 p-3 text-sm">{formula}</pre>)}
          <p className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-400">{citation} · {doc.name}</p>
        </article>
        {!!selection.text && <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-cyan-500/20 bg-cyan-950/30 p-3"><p className="min-w-0 flex-1 truncate text-xs text-cyan-100">Selected: “{selection.text}”</p><select aria-label="Highlight color" value={color} onChange={(event) => setColor(event.target.value as BookNoteColor)} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-xs text-white"><option value="yellow">Yellow</option><option value="blue">Blue</option><option value="green">Green</option><option value="pink">Pink</option></select><button onClick={() => addAnnotation('highlight')} className="inline-flex items-center gap-1 rounded-lg bg-amber-300 px-3 py-2 text-xs font-semibold text-slate-950"><Highlighter size={13}/> Highlight</button><button onClick={askSelection} className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/30 px-3 py-2 text-xs text-cyan-100"><Bot size={13}/> Ask AI</button></div>}
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3"><label className="min-w-48 flex-1 text-[10px] text-slate-400">Personal note {selection.text ? '(attached to selected passage)' : `(${citation})`}<textarea value={noteDraft} onChange={(event) => setNoteDraft(event.target.value.slice(0, 2000))} rows={2} placeholder="Write a note for this page or selected passage…" className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs text-white"/></label><button disabled={!noteDraft.trim()} onClick={() => addAnnotation('note')} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:opacity-40"><MessageSquareText size={13}/> Save note</button><button onClick={() => onAskAi(`Explain the formulas, tables, and visual descriptions present on ${citation} in "${doc.name}". Use only retrieved evidence and cite exact locations.`, boundary)} className="inline-flex items-center gap-1 rounded-lg border border-violet-500/30 px-3 py-2 text-xs text-violet-100"><Sparkles size={13}/> Explain figures/formulas</button></div>
      </div>
      <aside className="space-y-3">
        <section className="rounded-xl border border-slate-800 bg-slate-950/55 p-3"><h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-white"><BookOpen size={14} className="text-cyan-300"/> Bookmarks</h3>{!bookState.bookmarks.length && <p className="text-[10px] text-slate-500">Bookmark a page to return here quickly.</p>}{bookState.bookmarks.map((item) => <div key={item.id} className="mb-1 flex items-center gap-1 rounded-lg bg-slate-900 p-2"><button onClick={() => onPageChange(item.pageNumber)} className="min-w-0 flex-1 truncate text-left text-[10px] text-cyan-100">{item.citation}{item.label ? ` · ${item.label}` : ''}{item.documentVersion !== version ? ' · older version' : ''}</button><button onClick={() => setBookState((current) => removeBookNoteItem(current, item.id))} aria-label="Remove bookmark" className="text-slate-500 hover:text-rose-300">×</button></div>)}</section>
        <section className="rounded-xl border border-slate-800 bg-slate-950/55 p-3"><h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-white"><Highlighter size={14} className="text-amber-300"/> Page annotations</h3>{!currentAnnotations.length && <p className="text-[10px] text-slate-500">Highlights and notes from this page appear here.</p>}{currentAnnotations.map((item) => <div key={item.id} className="mb-2 rounded-lg border border-slate-800 bg-slate-900 p-2"><div className="flex items-start gap-2"><span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-sm ${colorStyles[item.color]}`}/><p className="min-w-0 flex-1 text-[10px] text-slate-300">{item.documentVersion !== version && <span className="text-amber-200">Older version · </span>}{item.quote ? `“${item.quote}”` : item.citation}{item.note && <span className="mt-1 block whitespace-pre-wrap text-slate-400">{item.note}</span>}</p><button onClick={() => setBookState((current) => removeBookNoteItem(current, item.id))} aria-label="Delete annotation" className="text-slate-500 hover:text-rose-300">×</button></div>{editingId === item.id ? <div className="mt-2"><textarea value={editingText} onChange={(event) => setEditingText(event.target.value)} className="w-full rounded bg-slate-950 p-2 text-[10px] text-white"/><button onClick={() => saveEdit(item.id)} className="mt-1 text-[10px] text-cyan-200">Save edit</button></div> : <button onClick={() => { setEditingId(item.id); setEditingText(item.note); }} className="mt-1 text-[10px] text-slate-500 hover:text-cyan-200">Edit note</button>}</div>)}</section>
        <section className="rounded-xl border border-slate-800 bg-slate-950/55 p-3"><h3 className="mb-2 text-xs font-semibold text-white">Reading analytics</h3><p className="text-[10px] leading-5 text-slate-400">{bookState.readPages.length} locations visited · {bookState.bookmarks.length} bookmarks · {bookState.annotations.length} annotations · {Math.floor(bookState.readingSeconds / 60)} minutes recorded</p></section>
        {!!bookState.conceptRecords.length && <section className="rounded-xl border border-slate-800 bg-slate-950/55 p-3"><h3 className="mb-2 text-xs font-semibold text-white">Source-linked concepts</h3>{bookState.conceptRecords.slice(-5).reverse().map((record) => <article key={record.id} className="mb-2 rounded-lg bg-slate-900 p-2"><p className="whitespace-pre-wrap text-[10px] leading-5 text-slate-300">{record.text}</p><p className="mt-1 text-[9px] text-cyan-200">{record.citation}{record.documentVersion !== version ? ' · older source version' : ''}</p></article>)}</section>}
        {message && <p role="status" className="text-[10px] text-emerald-300">{message}</p>}{error && <p role="alert" className="text-[10px] text-rose-300">{error}</p>}
      </aside>
    </div>
  </div>;
};
