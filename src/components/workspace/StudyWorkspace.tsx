import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, BookOpenCheck, Bot, ChevronLeft, ChevronRight, Code2, FileImage, FileText, FolderOpen, Minimize2, Plus, Presentation, Shield, X, Maximize2, Pause, Play, Clock, Wrench, Upload, BrainCircuit, Minus, Grip, Camera, Mic } from 'lucide-react';
import type { DocumentItem, UserProfile } from '../../types';
import { storageService } from '../../services/storage';
import { documentService } from '../../services/documents';
import { apiService } from '../../services/api';
import { AiTutor } from '../study/AiTutor';
import { BookNoteReader } from './BookNoteReader';
import { StudyLocker } from './StudyLocker';
import { VivaPractice } from './VivaPractice';
import { FaceFocusMonitor } from './FaceFocusMonitor';
import { WhiteMusicPlayer } from '../audio/WhiteMusicPlayer';

const CodingLab = lazy(() => import('../coding/CodingLab').then((module) => ({ default: module.CodingLab })));
const MeetWorkspace = lazy(() => import('../meet/MeetWorkspace').then((module) => ({ default: module.MeetWorkspace })));
type WorkspaceTool = 'reader' | 'board' | 'coding' | 'tutor' | 'viva';
export type FocusTool = Exclude<WorkspaceTool, 'reader'> | 'tracker';
type FocusWindowState = { id: FocusTool; x: number; y: number; width: number; height: number; z: number; minimized: boolean; maximized: boolean };
type SavedWorkspace = { openIds: string[]; activeId: string; minimizedIds: string[]; pages: Record<string, number>; zooms: Record<string, number>; tool: WorkspaceTool; splitView: boolean; readerMode: 'view' | 'parse' };
const OPEN_LIMIT = 24;
const focusWindowsKey = (userId: string) => `nexora_focus_windows_${encodeURIComponent(userId)}`;
const defaultFocusWindows = (userId: string): FocusWindowState[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(focusWindowsKey(userId)) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => ['board','coding','tutor','viva','tracker'].includes(item?.id) && [item.x,item.y,item.width,item.height,item.z].every(Number.isFinite)).slice(0, 5).map((item) => ({ id: item.id, x: item.x, y: item.y, width: Math.max(320, item.width), height: Math.max(220, item.height), z: item.z, minimized: Boolean(item.minimized), maximized: Boolean(item.maximized) })) : [];
  } catch { return []; }
};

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

interface Props { profile: UserProfile; theme: 'dark' | 'light'; onSignIn: () => void; initialTool?: WorkspaceTool; initialFocusTool?: FocusTool; forceFocusMode?: boolean; onFocusExit?: () => void; focusExitLabel?: string }
export const StudyWorkspace: React.FC<Props> = ({ profile, theme, onSignIn, initialTool, initialFocusTool, forceFocusMode = false, onFocusExit, focusExitLabel = 'Exit study room' }) => {
  const [documents, setDocuments] = useState<DocumentItem[]>(() => documentService.list(profile.id).filter((doc) => doc.studentId === profile.id));
  const [saved, setSaved] = useState(() => { const value = readSaved(profile.id); return initialTool ? { ...value, tool: initialTool } : value; });
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [bookNoteBoundaryPage, setBookNoteBoundaryPage] = useState<number>();
  const [bookNotePrompt, setBookNotePrompt] = useState('');
  const [lockerOpen, setLockerOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(() => forceFocusMode || localStorage.getItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`) === 'true');
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerEnd, setTimerEnd] = useState<number | null>(null);
  const [alarmActive, setAlarmActive] = useState(false);
  const [timerNotice, setTimerNotice] = useState('Ready when you are');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [focusWindows, setFocusWindows] = useState<FocusWindowState[]>(() => {
    const existing = defaultFocusWindows(profile.id);
    if (!initialFocusTool || existing.some((item) => item.id === initialFocusTool)) return existing;
    return [...existing, { id: initialFocusTool, x: 30, y: 100, width: Math.max(320, Math.min(560, window.innerWidth - 32)), height: Math.max(280, Math.min(440, window.innerHeight - 140)), z: 221, minimized: false, maximized: false }];
  });
  const dragWindowRef = useRef<{ id: FocusTool; pointerX: number; pointerY: number; x: number; y: number; resize: boolean; width: number; height: number } | null>(null);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight, offsetLeft: 0 }));
  const fileRef = useRef<HTMLInputElement>(null);
  const activeDocument = documents.find((doc) => doc.id === saved.activeId && saved.openIds.includes(doc.id));
  const activePageNumber = activeDocument ? Math.max(1, Math.min(saved.pages[activeDocument.id] || 1, activeDocument.pageCount || 1)) : 1;
  const activePage = activeDocument?.pages?.find((page) => page.pageNumber === activePageNumber) || activeDocument?.pages?.[activePageNumber - 1];
  const activeMinimized = Boolean(activeDocument && saved.minimizedIds.includes(activeDocument.id));
  const update = useCallback((updater: (current: SavedWorkspace) => SavedWorkspace) => setSaved((current) => updater(current)), []);

  useEffect(() => {
    if (!focusMode) return;
    const previousOverflow = document.body.style.overflow;
    const appMain = document.querySelector('main') as HTMLElement | null;
    const previousMainZ = appMain?.style.zIndex || '';
    const previousMainPosition = appMain?.style.position || '';
    document.body.style.overflow = 'hidden';
    if (appMain) { appMain.style.zIndex = '2147483000'; appMain.style.position = 'relative'; }
    return () => { document.body.style.overflow = previousOverflow; if (appMain) { appMain.style.zIndex = previousMainZ; appMain.style.position = previousMainPosition; } };
  }, [focusMode]);
  useEffect(() => {
    setDocuments(documentService.list(profile.id).filter((doc) => doc.studentId === profile.id));
    const next = readSaved(profile.id); setSaved(initialTool ? { ...next, tool: initialTool } : next);
    setFocusMode(forceFocusMode || localStorage.getItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`) === 'true');
    const nextWindows = defaultFocusWindows(profile.id);
    if (initialFocusTool && !nextWindows.some((item) => item.id === initialFocusTool)) nextWindows.push({ id: initialFocusTool, x: 30, y: 100, width: Math.max(320, Math.min(560, window.innerWidth - 32)), height: Math.max(280, Math.min(440, window.innerHeight - 140)), z: 221, minimized: false, maximized: false });
    setFocusWindows(nextWindows);
  }, [profile.id, initialTool, initialFocusTool, forceFocusMode]);
  useEffect(() => {
    if (!timerEnd) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000)); setSecondsLeft(remaining);
      if (!remaining) { setTimerEnd(null); setTimerNotice('Focus block complete · pause the alarm to silence it'); setAlarmActive(true); storageService.addStudySession({ id: `focus_room_${profile.id}_${Date.now()}`, courseTitle: 'Focus Room', courseCode: 'FOCUS', durationMinutes: focusMinutes, type: 'countdown', timestamp: new Date().toISOString(), notes: 'Completed immersive study workspace timer. Timer completion is not evidence of academic mastery.' }); }
    };
    tick(); const interval = window.setInterval(tick, 500); return () => window.clearInterval(interval);
  }, [timerEnd, profile.id, focusMinutes]);
  useEffect(() => {
    if (!alarmActive) return;
    const Audio = window.AudioContext || (window as any).webkitAudioContext; if (!Audio) return;
    const context = new Audio(); let frequency = 880;
    const beep = () => { void context.resume().then(() => { const oscillator = context.createOscillator(); const gain = context.createGain(); oscillator.frequency.value = frequency; gain.gain.value = 0.12; oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.18); frequency = frequency === 880 ? 660 : 880; }); };
    beep(); const interval = window.setInterval(beep, 850); return () => { window.clearInterval(interval); void context.close(); };
  }, [alarmActive]);
  useEffect(() => { localStorage.setItem(keyFor(profile.id), JSON.stringify(saved)); }, [profile.id, saved]);
  useEffect(() => { try { localStorage.setItem(focusWindowsKey(profile.id), JSON.stringify(focusWindows)); } catch { /* Keep window controls usable if storage is unavailable. */ } }, [profile.id, focusWindows]);
  useEffect(() => {
    const moveResizeHandle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && focusMode) { if (onFocusExit) onFocusExit(); else setToolsOpen(false); return; }
      if (event.altKey && event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault(); setFocusMode((current) => { const next=!current; localStorage.setItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`, String(next)); return next; });
      }
    };
    window.addEventListener('keydown', moveResizeHandle); return () => window.removeEventListener('keydown', moveResizeHandle);
  }, [profile.id, focusMode, onFocusExit]);
  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight, offsetLeft: focusMode ? Math.max(0, document.querySelector('main')?.getBoundingClientRect().left || 0) : 0 });
    const onMove = (event: PointerEvent) => {
      const drag = dragWindowRef.current; if (!drag) return;
      setFocusWindows((windows) => windows.map((item) => item.id !== drag.id ? item : drag.resize
        ? { ...item, width: Math.max(320, Math.min(window.innerWidth - item.x, drag.width + event.clientX - drag.pointerX)), height: Math.max(220, Math.min(window.innerHeight - item.y, drag.height + event.clientY - drag.pointerY)) }
        : { ...item, x: Math.max(0, Math.min(window.innerWidth - Math.min(120, item.width), drag.x + event.clientX - drag.pointerX)), y: Math.max(66, Math.min(window.innerHeight - 48, drag.y + event.clientY - drag.pointerY)) }));
    };
    const onUp = () => { dragWindowRef.current = null; };
    onResize();
    window.addEventListener('resize', onResize); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [focusMode]);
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
    }).catch(() => { if (!controller.signal.aborted) {
      const hasCachedText = Boolean(activeDocument.pages?.some((page) => page.text?.trim()) || activeDocument.extractedText?.trim());
      setError(hasCachedText
        ? `Could not fetch the original file for ${activeDocument.name}. Your saved extracted text is still available below.`
        : `Could not fetch ${activeDocument.name}. Reconnect and reopen the document to retry.`);
    } });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [activeDocument?.id, activeDocument?.parsedStructure?.cloudIndexed]);
  useEffect(() => { setBookNoteBoundaryPage(undefined); }, [activeDocument?.id]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); setFocusMode((value) => { const next = !value; localStorage.setItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`, String(next)); return next; }); }
      if (event.key === 'Escape') { setFocusMode(false); localStorage.setItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`, 'false'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [profile.id]);

  const askBookNoteAi = (prompt: string, boundaryPage?: number) => {
    if (boundaryPage != null) setBookNoteBoundaryPage(boundaryPage);
    setBookNotePrompt(prompt);
    update((current) => ({ ...current, tool: 'tutor', splitView: true }));
  };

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
    { id: 'reader', label: 'BookNote', icon: BookOpen }, { id: 'board', label: 'Smart Board', icon: BookOpen },
    { id: 'coding', label: 'Coding Lab', icon: Code2 }, { id: 'tutor', label: 'Study AI', icon: Bot }, { id: 'viva', label: 'Viva Practice', icon: BookOpenCheck }
  ];
  const recentDocuments = useMemo(() => documents.slice(0, 12), [documents]);
  const addFocusWindow = (id: FocusTool) => setFocusWindows((current) => {
    const existing = current.find((item) => item.id === id);
    const z = Math.max(220, ...current.map((item) => item.z + 1));
    if (existing) return current.map((item) => item.id === id ? { ...item, minimized: false, maximized: false, z } : item);
    const offset = current.length * 34;
    return [...current, { id, x: Math.max(16, viewport.width - 590 - offset), y: Math.max(76, 88 + offset), width: Math.min(560, viewport.width - 32), height: Math.min(500, viewport.height - 120), z, minimized: false, maximized: false }];
  });
  const focusToolDetails: Record<FocusTool, { label: string; icon: React.ElementType }> = {
    tutor: { label: 'AI Study Helper', icon: BrainCircuit }, board: { label: 'Smart Board', icon: BookOpenCheck },
    coding: { label: 'Coding Lab', icon: Code2 }, viva: { label: 'Viva Practice', icon: Bot },
    tracker: { label: 'Face & Voice Tracker', icon: Camera }
  };
  const renderFocusTool = (id: FocusTool) => {
    switch (id) {
      case 'tutor': return <AiTutor simpleMode workspaceDocument={activeDocument} workspacePage={activePageNumber} readingBoundaryPage={bookNoteBoundaryPage} initialPrompt={bookNotePrompt}/>;
      case 'board': return <Suspense fallback={<p className="p-5 text-sm text-slate-400">Opening Smart Board…</p>}><MeetWorkspace profile={profile} theme={theme} onSignIn={onSignIn}/></Suspense>;
      case 'coding': return <Suspense fallback={<p className="p-5 text-sm text-slate-400">Opening Coding Lab…</p>}><CodingLab userId={profile.id} displayName={profile.displayName}/></Suspense>;
      case 'viva': return <VivaPractice profile={profile}/>;
      case 'tracker': return null;
    }
  };

  const exitFocusRoom = () => {
    setFocusMode(false);
    setAlarmActive(false);
    setTimerEnd(null);
    setFocusWindows([]);
    localStorage.setItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`, 'false');
    onFocusExit?.();
  };

  const workspaceContent = <div style={focusMode ? { left: -viewport.offsetLeft, top: 0, width: viewport.width + viewport.offsetLeft, height: viewport.height } : undefined} className={`nexora-liquid-surface isolate ${focusMode ? '!fixed !z-[9999] !max-w-none !overflow-y-auto !rounded-none !border-0 !bg-slate-950' : 'relative mx-auto min-h-[78vh] max-w-[1500px] overflow-hidden rounded-3xl border border-slate-700/70 bg-transparent shadow-2xl shadow-cyan-950/20'}`}>
    <div className="relative z-10">
    <input ref={fileRef} type="file" multiple accept=".pdf,.pptx,.docx,.jpg,.jpeg,.png,.webp,.txt,.md,.csv" className="hidden" onChange={(event) => { if (event.target.files) void uploadFiles(event.target.files); event.target.value = ''; }} />
    <header className={`flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/90 px-4 py-3 sm:px-6 ${focusMode ? 'sticky top-0 z-30 backdrop-blur-xl' : ''}`}>
      <div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl border border-cyan-400/25 bg-cyan-500/10 text-cyan-300"><BookOpen size={18} /></span><div><h1 className="text-sm font-bold text-white">{focusMode ? 'NEXORA Focus Room' : 'My Study Workspace'}</h1><p className="text-[10px] text-slate-400">{focusMode ? timerNotice : `Saved for ${profile.displayName}`}</p></div></div>
      <div className="flex flex-wrap items-center gap-2">{focusMode && <><label className="flex items-center gap-2 rounded-xl border border-slate-700 px-2 py-1.5 text-[10px] text-slate-300"><Clock size={14}/><input type="number" min={1} max={180} value={focusMinutes} onChange={(event) => { const value = Math.max(1, Math.min(180, Number(event.target.value) || 1)); setFocusMinutes(value); if (!timerEnd) setSecondsLeft(value * 60); }} aria-label="Focus timer minutes" className="w-12 bg-transparent text-center text-sm text-white"/>min</label><span role="timer" aria-live="off" className={`min-w-16 font-mono text-sm font-bold tabular-nums ${alarmActive ? 'text-rose-200' : 'text-cyan-100'}`}>{Math.floor(secondsLeft/60).toString().padStart(2,'0')}:{(secondsLeft%60).toString().padStart(2,'0')}</span>{alarmActive ? <button onClick={() => { setAlarmActive(false); setTimerNotice('Alarm paused'); }} className="rounded-lg bg-rose-300 px-3 py-2 text-xs font-bold text-slate-950"><Pause size={14} className="mr-1 inline"/>Pause alarm</button> : <button aria-label={timerEnd ? 'Pause focus timer' : 'Start focus timer'} onClick={() => { if (timerEnd) { setSecondsLeft(Math.max(0, Math.ceil((timerEnd - Date.now())/1000))); setTimerEnd(null); setTimerNotice('Timer paused'); } else { const duration = secondsLeft > 0 ? secondsLeft : focusMinutes * 60; setSecondsLeft(duration); setAlarmActive(false); setTimerEnd(Date.now() + duration * 1000); setTimerNotice('Focus block in progress'); } }} className="rounded-lg bg-cyan-300 p-2 text-slate-950">{timerEnd ? <Pause size={15}/> : <Play size={15}/>}</button>}<button onClick={() => { setTimerEnd(null); setAlarmActive(false); setSecondsLeft(focusMinutes*60); setTimerNotice('Ready when you are'); }} className="rounded-lg border border-slate-700 px-2 py-2 text-[10px] text-slate-300">Reset</button><WhiteMusicPlayer/></>}{activeDocument && <button onClick={() => update((current) => ({ ...current, splitView: !current.splitView }))} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-cyan-500/40">{saved.splitView ? 'Close split view' : 'Split view'}</button>}<button onClick={() => setLockerOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100"><Shield size={14}/>Study Locker</button><button onClick={() => fileRef.current?.click()} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"><Plus size={15} />{busy ? 'Opening…' : 'Open documents'}</button><button onClick={() => { if (focusMode) exitFocusRoom(); else { setFocusMode(true); localStorage.setItem(`nexora_workspace_focus_${encodeURIComponent(profile.id)}`,'true'); } }} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300">{focusMode ? focusExitLabel : <><Maximize2 size={13} className="mr-1 inline"/>Focus mode</>}</button></div>
    </header>
    <nav className={`sticky top-[65px] z-20 flex items-center gap-2 overflow-x-auto border-b border-slate-800 bg-slate-950/95 px-3 py-2 backdrop-blur-xl ${focusMode ? 'hidden' : ''}`} aria-label="Workspace applications">
      {tools.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => update((current) => ({ ...current, tool: id, splitView: id !== 'reader' && Boolean(current.activeId) ? true : current.splitView }))} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs transition-colors ${saved.tool === id ? 'bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-400/30' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}><Icon size={15} />{label}</button>)}
      {saved.minimizedIds.map((id) => { const doc = documents.find((item) => item.id === id); return doc ? <button key={id} onClick={() => openDocument(id)} className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 px-2 py-1.5 text-[10px] text-amber-200"><Minimize2 size={12} />{doc.name}</button> : null; })}
    </nav>
    <div className="flex min-h-[68vh] flex-col lg:flex-row">
      <aside className={`w-full shrink-0 border-b border-slate-800 bg-slate-900/45 p-3 lg:w-56 lg:border-b-0 lg:border-r ${focusMode ? 'hidden' : ''}`}>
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
          {(focusMode || saved.tool === 'reader') && activeDocument && !activeMinimized && <BookNoteReader key={`${profile.id}:${activeDocument.id}`} document={activeDocument} ownerId={profile.id} pageNumber={activePageNumber} zoom={zoom} sourceUrl={sourceUrl} readerMode={saved.readerMode} onPageChange={(page) => update((current) => ({ ...current, pages: { ...current.pages, [activeDocument.id]: page } }))} onZoomChange={(value) => update((current) => ({ ...current, zooms: { ...current.zooms, [activeDocument.id]: value } }))} onReaderModeChange={(mode) => update((current) => ({ ...current, readerMode: mode }))} onAskAi={askBookNoteAi} onReadingBoundaryChange={setBookNoteBoundaryPage} /> }
          {(focusMode || saved.tool === 'reader') && (!activeDocument || activeMinimized) && <div className="grid min-h-[58vh] place-items-center p-6 text-center"><div><BookOpen className="mx-auto mb-3 text-cyan-300"/><h2 className="text-sm font-semibold text-white">Your study room is ready</h2><p className="mt-1 text-xs text-slate-400">Open a saved document or drop files here to start.</p><button onClick={() => fileRef.current?.click()} className="mt-4 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950">Choose documents</button></div></div>}
          {!focusMode && saved.tool !== 'reader' && <div className={`flex min-h-[58vh] flex-col gap-3 overflow-auto p-2 sm:p-4 ${saved.splitView && activeDocument ? 'lg:flex-row' : ''}`}>
            {saved.splitView && activeDocument && <aside className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-white p-4 text-slate-900 lg:max-h-[68vh] lg:overflow-auto"><div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-200 pb-2"><span className="truncate text-xs font-bold">{activeDocument.name} · {activePage?.citationLabel || `Page ${activePageNumber}`}</span><button onClick={() => update((current) => ({ ...current, tool: 'reader' }))} className="shrink-0 text-[10px] text-cyan-800">Open reader</button></div><div className="whitespace-pre-wrap text-xs leading-6">{activePage?.text || 'No extracted text is available for this page.'}</div></aside>}
            <div className={`min-w-0 ${saved.splitView && activeDocument ? 'flex-1' : 'w-full'}`}>{saved.tool === 'tutor' && <AiTutor workspaceDocument={activeDocument} workspacePage={activePageNumber} readingBoundaryPage={bookNoteBoundaryPage} initialPrompt={bookNotePrompt} />} {saved.tool === 'viva' && <VivaPractice profile={profile}/>} {saved.tool === 'coding' && <Suspense fallback={<p className="p-5 text-sm text-slate-400">Opening Coding Lab…</p>}><CodingLab userId={profile.id} displayName={profile.displayName}/></Suspense>} {saved.tool === 'board' && <Suspense fallback={<p className="p-5 text-sm text-slate-400">Opening Smart Board…</p>}><MeetWorkspace profile={profile} theme={theme} onSignIn={onSignIn}/></Suspense>}</div>
          </div>}
          {focusMode && focusWindows.filter((item) => !item.minimized).sort((a,b) => a.z-b.z).map((item) => {
            const details = focusToolDetails[item.id]; const Icon = details.icon;
            const bounds = item.maximized ? { left: 12 - viewport.offsetLeft, top: 78, width: viewport.width - 24 + viewport.offsetLeft, height: viewport.height - 94 } : { left: item.x - viewport.offsetLeft, top: item.y, width: item.width, height: item.height };
            return <section key={item.id} onPointerDown={() => setFocusWindows((current) => current.map((windowItem) => windowItem.id === item.id ? { ...windowItem, z: Math.max(220, ...current.map((candidate) => candidate.z + 1)) } : windowItem))} className="fixed flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-600/80 bg-slate-950/95 shadow-2xl shadow-black/60 backdrop-blur-xl" style={{ ...bounds, zIndex: item.z }}>
              <header onPointerDown={(event) => { if ((event.target as HTMLElement).closest('button')) return; if (!item.maximized) dragWindowRef.current = { id: item.id, pointerX: event.clientX, pointerY: event.clientY, x: item.x, y: item.y, width: item.width, height: item.height, resize: false }; }} className="flex min-h-11 cursor-move items-center gap-2 border-b border-slate-800 bg-slate-900 px-3">
                <Icon size={15} className="text-cyan-300"/><strong className="min-w-0 flex-1 truncate text-xs text-slate-100">{details.label}</strong>
                <button type="button" title="Minimize window" aria-label={`Minimize ${details.label}`} onClick={() => setFocusWindows((current) => current.map((windowItem) => windowItem.id === item.id ? { ...windowItem, minimized: true } : windowItem))} className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white"><Minus size={14}/></button>
                <button type="button" title={item.maximized ? 'Restore window' : 'Maximize window'} aria-label={item.maximized ? `Restore ${details.label}` : `Maximize ${details.label}`} onClick={() => setFocusWindows((current) => current.map((windowItem) => windowItem.id === item.id ? { ...windowItem, maximized: !windowItem.maximized, minimized: false } : windowItem))} className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white">{item.maximized ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}</button>
                <button type="button" title="Close window" aria-label={`Close ${details.label}`} onClick={() => setFocusWindows((current) => current.filter((windowItem) => windowItem.id !== item.id))} className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-200"><X size={14}/></button>
              </header>
          <div className="min-h-0 flex-1 overflow-auto p-2">{item.id === 'tracker' ? null : renderFocusTool(item.id)}</div>
              {item.id === 'tracker' && <div className="p-2"><FaceFocusMonitor onEyesClosed={() => { if (timerEnd) { setSecondsLeft(Math.max(0, Math.ceil((timerEnd-Date.now())/1000))); setTimerEnd(null); } setAlarmActive(true); setFocusPaused(true); setTimerNotice('Focus paused after an uncertain eye-closure cue.'); }}/></div>}
              {!item.maximized && <button type="button" aria-label={`Resize ${details.label}`} title="Resize window" onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); dragWindowRef.current = { id: item.id, pointerX: event.clientX, pointerY: event.clientY, x: item.x, y: item.y, width: item.width, height: item.height, resize: true }; }} className="absolute bottom-0 right-0 cursor-nwse-resize rounded-tl-lg bg-slate-800 p-1 text-slate-300"><Grip size={14}/></button>}
            </section>;
          })}
          {focusMode && focusWindows.some((item) => item.minimized) && <div className="fixed bottom-5 left-5 z-[220] flex max-w-[55vw] gap-2 overflow-x-auto rounded-xl border border-slate-700 bg-slate-950/90 p-2 backdrop-blur-xl">{focusWindows.filter((item) => item.minimized).map((item) => { const Icon=focusToolDetails[item.id].icon; return <button key={item.id} type="button" onClick={() => setFocusWindows((current) => current.map((windowItem) => windowItem.id === item.id ? { ...windowItem, minimized: false, z: Math.max(220, ...current.map((candidate) => candidate.z + 1)) } : windowItem))} className="flex shrink-0 items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-[10px] text-slate-100"><Icon size={13}/>{focusToolDetails[item.id].label}</button>; })}</div>}
        </div>
      </main>
    </div>
    </div>
    {focusMode && <><div className="fixed bottom-5 right-5 z-[220]" onMouseEnter={() => setToolsOpen(true)} onMouseLeave={() => setToolsOpen(false)}><button aria-label="Open focus tools" aria-expanded={toolsOpen} onClick={() => setToolsOpen((open) => !open)} className="grid h-14 w-14 place-items-center rounded-full border border-cyan-200/50 bg-cyan-300 text-slate-950 shadow-[0_0_35px_rgba(34,211,238,.35)]"><Wrench size={20}/><span className="sr-only">Focus tools</span></button>{toolsOpen && <section className="absolute bottom-16 right-0 w-60 rounded-2xl border border-slate-700 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-xl" aria-label="Focus tools"><p className="px-2 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Add a tool window</p><button onClick={() => { setFocusWindows((current) => current.some((item) => item.id === 'tracker') ? current.map((item) => item.id === 'tracker' ? { ...item, minimized: false } : item) : [...current, { id: 'tracker', x: 30, y: 100, width: Math.max(320, Math.min(420, viewport.width - 32)), height: 330, z: Math.max(220, ...current.map((item) => item.z + 1)), minimized: false, maximized: false }]); setToolsOpen(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-100 hover:bg-slate-800"><Camera size={16} className="text-violet-300"/>Face & voice tracker</button>{(['tutor','board','coding','viva'] as FocusTool[]).map((id) => { const Icon=focusToolDetails[id].icon; return <button key={id} onClick={() => { addFocusWindow(id); setToolsOpen(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-100 hover:bg-slate-800"><Icon size={16} className="text-cyan-300"/>{focusToolDetails[id].label}</button>; })}<button onClick={() => fileRef.current?.click()} className="mt-2 flex w-full items-center gap-3 rounded-xl border-t border-slate-800 px-3 py-3 text-left text-xs text-cyan-100 hover:bg-slate-800"><Upload size={16}/>Upload document or image</button><button onClick={exitFocusRoom} className="mt-1 w-full rounded-xl px-3 py-2 text-left text-xs text-slate-400 hover:bg-slate-800">{focusExitLabel}</button></section>}</div>{focusPaused && <div className="pointer-events-none fixed inset-x-0 top-16 z-[210] flex justify-center p-3"><section role="status" className="pointer-events-auto flex max-w-2xl flex-wrap items-center gap-3 rounded-2xl border border-amber-300/30 bg-slate-900 p-3 shadow-2xl"><h2 className="text-sm font-bold text-amber-100">Focus paused</h2><p className="mt-2 text-sm leading-6 text-slate-300">The optional camera signal suggests your eyes may have been closed for several seconds. This can be inaccurate and does not determine whether you are asleep.</p><p className="mt-2 text-xs text-slate-400">Your timer is paused. Stop the alert using Pause alarm, then resume when ready.</p><button onClick={() => { setAlarmActive(false); setFocusPaused(false); }} className="mt-5 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950">Resume study</button><button onClick={() => { setAlarmActive(false); setFocusPaused(false); }} className="rounded-xl border border-slate-700 px-4 py-3 text-sm text-slate-300">Dismiss cue</button></section></div>}</>}
    {lockerOpen && <StudyLocker ownerId={profile.id} documents={documents} onClose={() => setLockerOpen(false)} onSignIn={onSignIn}/>}
  </div>;
  return workspaceContent;
};
