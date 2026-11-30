import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Bot, ChevronLeft, ChevronRight, Code2, FileImage, FileText, FolderOpen, Minimize2, Plus, Presentation, X } from 'lucide-react';
import type { DocumentItem, UserProfile } from '../../types';
import { documentService } from '../../services/documents';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { AiTutor } from '../study/AiTutor';
import { StudyAtmosphereBackground } from '../layout/StudyAtmosphereBackground';

const CodingLab = lazy(() => import('../coding/CodingLab').then((module) => ({ default: module.CodingLab })));
const MeetWorkspace = lazy(() => import('../meet/MeetWorkspace').then((module) => ({ default: module.MeetWorkspace })));
type WorkspaceTool = 'reader' | 'board' | 'coding' | 'tutor';
type SavedWorkspace = { openIds: string[]; activeId: string; minimizedIds: string[]; pages: Record<string, number>; zooms: Record<string, number>; tool: WorkspaceTool; splitView: boolean; readerMode: 'view' | 'parse' };
const OPEN_LIMIT = 24;

const keyFor = (userId: string) => `nexora_study_workspace_${encodeURIComponent(userId)}`;
function readSaved(userId: string): SavedWorkspace {
  try {
    const value = JSON.parse(localStorage.getItem(keyFor(userId)) || '{}');
    return {
      openIds: Array.isArray(value.openIds) ? value.openIds.filter((id: unknown) => typeof id === 'string').slice(0, OPEN_LIMIT) : [],
      activeId: typeof value.activeId === 'string' ? value.activeId : '',
      minimizedIds: Array.isArray(value.minimizedIds) ? value.minimizedIds.filter((id: unknown) => typeof id === 'string') : [],
      pages: value.pages && typeof value.pages === 'object' ? value.pages : {},
      zooms: value.zooms && typeof value.zooms === 'object' ? value.zooms : {},
      tool: ['reader', 'board', 'coding', 'tutor'].includes(value.tool) ? value.tool : 'reader', splitView: Boolean(value.splitView),
      readerMode: value.readerMode === 'parse' ? 'parse' : 'view'
    };
  } catch { return { openIds: [], activeId: '', minimizedIds: [], pages: {}, zooms: {}, tool: 'reader', splitView: false, readerMode: 'view' }; }
}

interface Props { profile: UserProfile; theme: 'dark' | 'light'; onSignIn: () => void }
export const StudyWorkspace: React.FC<Props> = ({ profile, theme, onSignIn }) => {
  const [documents, setDocuments] = useState<DocumentItem[]>(() => documentService.list(profile.id).filter((doc) => doc.studentId === profile.id));
  const [saved, setSaved] = useState(() => readSaved(profile.id));
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const activeDocument = documents.find((doc) => doc.id === saved.activeId && saved.openIds.includes(doc.id));
  const activePageNumber = activeDocument ? Math.max(1, Math.min(saved.pages[activeDocument.id] || 1, activeDocument.pageCount || 1)) : 1;
  const activePage = activeDocument?.pages?.find((page) => page.pageNumber === activePageNumber) || activeDocument?.pages?.[activePageNumber - 1];
  const activeMinimized = Boolean(activeDocument && saved.minimizedIds.includes(activeDocument.id));
  const update = useCallback((updater: (current: SavedWorkspace) => SavedWorkspace) => setSaved((current) => updater(current)), []);

  useEffect(() => {
    setDocuments(documentService.list(profile.id).filter((doc) => doc.studentId === profile.id));
    setSaved(readSaved(profile.id));
  }, [profile.id]);
  useEffect(() => { localStorage.setItem(keyFor(profile.id), JSON.stringify(saved)); }, [profile.id, saved]);
  useEffect(() => {
    const refresh = () => setDocuments(documentService.list(profile.id).filter((doc) => doc.studentId === profile.id));
    window.addEventListener('nexora:account-data-restored', refresh);
    window.addEventListener('nexora:account-data-changed', refresh);
    return () => { window.removeEventListener('nexora:account-data-restored', refresh); window.removeEventListener('nexora:account-data-changed', refresh); };
  }, [profile.id]);
  useEffect(() => {
    if (!activeDocument?.parsedStructure?.cloudIndexed) {
      setSourceUrl('');
      return;
    }
    const controller = new AbortController();
    let objectUrl = '';
    setSourceUrl('');
    apiService.fetchStudyDocumentContent(activeDocument.id, controller.signal).then((blob) => {
      if (blob && !controller.signal.aborted) {
        objectUrl = URL.createObjectURL(blob);
        setSourceUrl(objectUrl);
      }
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the original document.'); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [activeDocument?.id, activeDocument?.parsedStructure?.cloudIndexed]);

  const openDocument = (id: string) => update((current) => ({ ...current, openIds: [...current.openIds.filter((item) => item !== id), id].slice(-OPEN_LIMIT), activeId: id, minimizedIds: current.minimizedIds.filter((item) => item !== id), tool: 'reader' }));
  const closeDocument = (id: string) => update((current) => {
    const openIds = current.openIds.filter((item) => item !== id);
    return { ...current, openIds, activeId: current.activeId === id ? openIds.at(-1) || '' : current.activeId, minimizedIds: current.minimizedIds.filter((item) => item !== id) };
  });
  const uploadFiles = async (files: FileList | File[]) => {
    if (!files.length) return;
    setBusy(true); setError('');
    try {
      for (const file of Array.from(files)) {
        const result = await documentService.upload(file, profile.id);
        if (!result.document || result.error) throw new Error(result.error || `Could not process ${file.name}.`);
        setDocuments((current) => [result.document!, ...current.filter((doc) => doc.id !== result.document!.id)]);
        openDocument(result.document.id);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Document upload failed.'); }
    finally { setBusy(false); }
  };

  const pageCount = activeDocument?.pageCount || activeDocument?.pages?.length || 1;
  const zoom = activeDocument ? saved.zooms[activeDocument.id] || 100 : 100;
  const tools: Array<{ id: WorkspaceTool; label: string; icon: React.ElementType }> = [
    { id: 'reader', label: 'Documents', icon: FolderOpen }, { id: 'board', label: 'Smart Board', icon: BookOpen },
    { id: 'coding', label: 'Coding Lab', icon: Code2 }, { id: 'tutor', label: 'Study AI', icon: Bot }
  ];
  const recentDocuments = useMemo(() => documents.slice(0, 12), [documents]);

  return <div className="nexora-liquid-surface relative isolate mx-auto min-h-[78vh] max-w-[1500px] overflow-hidden rounded-3xl border border-slate-700/70 bg-transparent shadow-2xl shadow-cyan-950/20">
    <StudyAtmosphereBackground className="absolute inset-0" />
    <div className="relative z-10">
    <input ref={fileRef} type="file" multiple accept=".pdf,.pptx,.docx,.jpg,.jpeg,.png,.webp,.txt,.md,.csv" className="hidden" onChange={(event) => { if (event.target.files) void uploadFiles(event.target.files); event.target.value = ''; }} />
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/75 px-4 py-3 sm:px-6">
      <div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl border border-cyan-400/25 bg-cyan-500/10 text-cyan-300"><BookOpen size={18} /></span><div><h1 className="text-sm font-bold text-white">My Study Workspace</h1><p className="text-[10px] text-slate-400">Saved for {profile.displayName}</p></div></div>
      <div className="flex flex-wrap gap-2">{activeDocument && <button onClick={() => update((current) => ({ ...current, splitView: !current.splitView }))} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-cyan-500/40">{saved.splitView ? 'Close split view' : 'Split view'}</button>}<button onClick={() => fileRef.current?.click()} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"><Plus size={15} />{busy ? 'Opening…' : 'Open documents'}</button><span className="self-center text-[10px] text-emerald-300">Workspace saved</span></div>
    </header>
    <nav className="flex items-center gap-2 overflow-x-auto border-b border-slate-800 bg-slate-950/70 px-3 py-2" aria-label="Workspace applications">
      {tools.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => update((current) => ({ ...current, tool: id, splitView: id !== 'reader' && Boolean(current.activeId) ? true : current.splitView }))} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs transition-colors ${saved.tool === id ? 'bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-400/30' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}><Icon size={15} />{label}</button>)}
      {saved.minimizedIds.map((id) => { const doc = documents.find((item) => item.id === id); return doc ? <button key={id} onClick={() => openDocument(id)} className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 px-2 py-1.5 text-[10px] text-amber-200"><Minimize2 size={12} />{doc.name}</button> : null; })}
    </nav>
    <div className="flex min-h-[68vh] flex-col lg:flex-row">
      <aside className="w-full shrink-0 border-b border-slate-800 bg-slate-900/45 p-3 lg:w-56 lg:border-b-0 lg:border-r">
        <div className="mb-2 flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recent documents</span><button onClick={() => fileRef.current?.click()} title="Open document" className="rounded-lg p-1 text-slate-400 hover:text-cyan-300"><Plus size={14} /></button></div>
        <div className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">{recentDocuments.map((doc) => { const Icon = doc.type.toLowerCase().includes('ppt') ? Presentation : doc.type.toLowerCase().includes('image') ? FileImage : FileText; return <button key={doc.id} onClick={() => openDocument(doc.id)} className={`flex min-w-40 items-center gap-2 rounded-xl border p-2 text-left text-xs lg:min-w-0 ${doc.id === saved.activeId ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-100' : 'border-transparent text-slate-300 hover:bg-slate-800'}`}><Icon size={15} className="shrink-0 text-cyan-300" /><span className="min-w-0 flex-1 truncate">{doc.name}</span></button>; })}
          {!recentDocuments.length && <button onClick={() => fileRef.current?.click()} className="rounded-xl border border-dashed border-slate-700 p-3 text-left text-[11px] text-slate-400 hover:border-cyan-500/40">Open a PDF, presentation, document, or image</button>}
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-3 sm:p-5" onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); void uploadFiles(event.dataTransfer.files); }}>
        {saved.openIds.length > 0 && <div className="mb-3 flex gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70 p-1">{saved.openIds.map((id) => { const doc = documents.find((item) => item.id === id); return doc ? <div key={id} className={`flex shrink-0 items-center gap-1 rounded-lg ${saved.activeId === id ? 'bg-slate-800' : ''}`}><button onClick={() => openDocument(id)} className="max-w-44 truncate px-2 py-2 text-[10px] text-slate-200">{doc.name}</button><button onClick={() => update((current) => ({ ...current, minimizedIds: [...new Set([...current.minimizedIds, id])] }))} title="Minimize tab" className="rounded p-1 text-slate-500 hover:text-white"><Minimize2 size={12} /></button><button onClick={() => closeDocument(id)} title="Close document" className="rounded p-1 text-slate-500 hover:text-rose-300"><X size={12} /></button></div> : null; })}</div>}
        <div className={`relative min-h-[58vh] rounded-2xl border ${dragging ? 'border-cyan-300 bg-cyan-500/10' : 'border-slate-800 bg-slate-900/45'}`}>
          {dragging && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-slate-950/80 text-sm font-semibold text-cyan-200">Drop documents to open</div>}
          {error && <p role="alert" className="m-4 rounded-lg border border-rose-500/30 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</p>}
          {saved.tool === 'reader' && activeDocument && !activeMinimized && <div className="mx-auto max-w-5xl p-3 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><h2 className="truncate text-sm font-bold text-white">{activeDocument.name}</h2><p className="text-[10px] text-slate-500">{activeDocument.type.toUpperCase()} · {pageCount} pages or slides</p></div><div className="flex items-center gap-1"><button onClick={() => update((current) => ({ ...current, zooms: { ...current.zooms, [activeDocument.id]: Math.max(60, zoom - 10) } }))} className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300">−</button><span className="px-1 text-[10px] text-slate-400">{zoom}%</span><button onClick={() => update((current) => ({ ...current, zooms: { ...current.zooms, [activeDocument.id]: Math.min(180, zoom + 10) } }))} className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300">+</button><button onClick={() => update((current) => ({ ...current, minimizedIds: [...new Set([...current.minimizedIds, activeDocument.id])] }))} title="Minimize document" className="ml-1 rounded-lg border border-slate-700 p-1.5 text-slate-300"><Minimize2 size={14} /></button><button onClick={() => update((current) => ({ ...current, tool: 'tutor' }))} title="Ask Study AI about this document" className="rounded-lg border border-cyan-500/30 p-1.5 text-cyan-200"><Bot size={14} /></button></div></div>
            <div className="mb-3 flex gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1" role="tablist" aria-label="Document display mode">
              <button role="tab" aria-selected={saved.readerMode === 'view'} onClick={() => update((current) => ({ ...current, readerMode: 'view' }))} className={`rounded-lg px-3 py-2 text-xs font-semibold ${saved.readerMode === 'view' ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400 hover:text-white'}`}>View file</button>
              <button role="tab" aria-selected={saved.readerMode === 'parse'} onClick={() => update((current) => ({ ...current, readerMode: 'parse' }))} className={`rounded-lg px-3 py-2 text-xs font-semibold ${saved.readerMode === 'parse' ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400 hover:text-white'}`}>Parse text</button>
            </div>
            {saved.readerMode === 'view' && <>
              {sourceUrl && /pdf/i.test(`${activeDocument.type} ${activeDocument.mimeType || ''}`) && <iframe title={activeDocument.name} src={`${sourceUrl}#page=${activePageNumber}&zoom=${zoom}`} className="mb-4 h-[68vh] min-h-[420px] w-full rounded-xl border border-slate-700 bg-white" />}
              {sourceUrl && /image|png|jpe?g|webp/i.test(`${activeDocument.type} ${activeDocument.mimeType || ''}`) && <div className="mb-4 grid min-h-[45vh] place-items-center overflow-auto rounded-xl border border-slate-700 bg-slate-950/70 p-3"><img src={sourceUrl} alt={activeDocument.name} className="max-h-[68vh] max-w-full rounded object-contain" style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'center' }} /></div>}
              {!sourceUrl && /pdf|image|png|jpe?g|webp/i.test(`${activeDocument.type} ${activeDocument.mimeType || ''}`) && <div className="mb-4 grid min-h-40 place-items-center rounded-xl border border-slate-700 bg-slate-950/60 p-6 text-center text-xs text-slate-400">{activeDocument.parsedStructure?.cloudIndexed ? 'Loading original file…' : 'Original file preview is not available for this older library item. Use Parse text to read its extracted content.'}</div>}
              {!/pdf|image|png|jpe?g|webp/i.test(`${activeDocument.type} ${activeDocument.mimeType || ''}`) && <div className="mb-4 max-h-[68vh] min-h-[45vh] overflow-auto rounded-xl border border-slate-300 bg-slate-100 p-4 sm:p-8" style={{ fontSize: `${Math.max(12, zoom * .14)}px` }}>
                <div className="mx-auto max-w-3xl rounded-lg bg-white p-5 shadow-sm sm:p-9">
                  <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-3"><span className="text-sm font-bold text-slate-800">{activeDocument.name}</span><span className="text-[10px] uppercase text-slate-400">{/ppt/i.test(activeDocument.type) ? 'Presentation' : /doc/i.test(activeDocument.type) ? 'Document' : 'Text file'}</span></div>
                  {activePage?.text ? <><h3 className="mb-4 text-lg font-bold text-slate-900">{activePage.title || (/ppt/i.test(activeDocument.type) ? `Slide ${activePageNumber}` : `Section ${activePageNumber}`)}</h3><div className="whitespace-pre-wrap leading-7 text-slate-800">{activePage.text}</div>{activePage.tables?.map((table, index) => <pre key={index} className="my-4 overflow-x-auto whitespace-pre-wrap rounded bg-slate-100 p-3 text-xs">{typeof table === 'string' ? table : table.rows.map((row) => row.join(' | ')).join('\n')}</pre>)}</> : <p className="text-sm text-slate-500">No readable content was extracted from this file. Try Parse text to inspect the parser result.</p>}
                  <p className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-400">{activePage?.citationLabel || `Page ${activePageNumber}`} · {activeDocument.name}</p>
                </div>
              </div>}
            </>}
            {saved.readerMode === 'parse' && <div className="max-h-[68vh] min-h-[45vh] overflow-auto rounded-xl border border-slate-300 bg-white px-5 py-7 text-slate-900 sm:px-10" style={{ fontSize: `${Math.max(12, zoom * .15)}px` }}><h3 className="mb-4 text-base font-bold">{activePage?.title || `Page ${activePageNumber}`}</h3>{activePage?.visualSummary && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Visual note: {activePage.visualSummary}</p>}{activePage?.text ? <div className="whitespace-pre-wrap leading-7">{activePage.text}</div> : <p className="text-sm text-slate-500">No extracted text is available for this page.</p>}{activePage?.tables?.map((table, index) => <pre key={index} className="my-4 overflow-x-auto whitespace-pre-wrap rounded bg-slate-100 p-3 text-xs">{typeof table === 'string' ? table : table.rows.map((row) => row.join(' | ')).join('\n')}</pre>)}<p className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-400">{activePage?.citationLabel || `Page ${activePageNumber}`} · {activeDocument.name}</p></div>}
            <div className="mt-3 flex items-center justify-center gap-3"><button disabled={activePageNumber <= 1} onClick={() => update((current) => ({ ...current, pages: { ...current.pages, [activeDocument.id]: activePageNumber - 1 } }))} className="rounded-lg border border-slate-700 p-2 text-slate-300 disabled:opacity-40"><ChevronLeft size={16} /></button><span className="text-xs text-slate-400">{activePageNumber} / {pageCount}</span><button disabled={activePageNumber >= pageCount} onClick={() => update((current) => ({ ...current, pages: { ...current.pages, [activeDocument.id]: activePageNumber + 1 } }))} className="rounded-lg border border-slate-700 p-2 text-slate-300 disabled:opacity-40"><ChevronRight size={16} /></button></div>
          </div>}
          {saved.tool === 'reader' && (!activeDocument || activeMinimized) && <div className="grid min-h-[58vh] place-items-center p-6 text-center"><div><BookOpen className="mx-auto mb-3 text-cyan-300"/><h2 className="text-sm font-semibold text-white">Your study room is ready</h2><p className="mt-1 text-xs text-slate-400">Open a saved document or drop files here to start.</p><button onClick={() => fileRef.current?.click()} className="mt-4 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950">Choose documents</button></div></div>}
          {saved.tool !== 'reader' && <div className={`flex min-h-[58vh] flex-col gap-3 overflow-auto p-2 sm:p-4 ${saved.splitView && activeDocument ? 'lg:flex-row' : ''}`}>
            {saved.splitView && activeDocument && <aside className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-white p-4 text-slate-900 lg:max-h-[68vh] lg:overflow-auto"><div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-200 pb-2"><span className="truncate text-xs font-bold">{activeDocument.name} · {activePage?.citationLabel || `Page ${activePageNumber}`}</span><button onClick={() => update((current) => ({ ...current, tool: 'reader' }))} className="shrink-0 text-[10px] text-cyan-800">Open reader</button></div><div className="whitespace-pre-wrap text-xs leading-6">{activePage?.text || 'No extracted text is available for this page.'}</div></aside>}
            <div className={`min-w-0 ${saved.splitView && activeDocument ? 'flex-1' : 'w-full'}`}>{saved.tool === 'tutor' && <AiTutor workspaceDocument={activeDocument} workspacePage={activePageNumber} />} {saved.tool === 'coding' && <Suspense fallback={<p className="p-5 text-sm text-slate-400">Opening Coding Lab…</p>}><CodingLab userId={profile.id} displayName={profile.displayName}/></Suspense>} {saved.tool === 'board' && <Suspense fallback={<p className="p-5 text-sm text-slate-400">Opening Smart Board…</p>}><MeetWorkspace profile={profile} theme={theme} onSignIn={onSignIn}/></Suspense>}</div>
          </div>}
        </div>
      </main>
    </div>
    </div>
  </div>;
};
