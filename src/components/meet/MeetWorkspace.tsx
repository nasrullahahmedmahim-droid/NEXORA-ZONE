import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw, exportToBlob, exportToSvg, serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import '@excalidraw/excalidraw/index.css';
import { ArrowLeft, Check, Clipboard, Copy, Download, ExternalLink, FileJson2, FileText, Image, Loader2, LockKeyhole, Pencil, Plus, Printer, Search, Share2, Trash2, Users, X } from 'lucide-react';
import type { UserProfile } from '../../types';
import { supabase } from '../../services/supabase';
import { whiteboardService, type WhiteboardPresence, type WhiteboardRecord } from '../../services/whiteboards';

type Props = { profile: UserProfile; theme: 'dark' | 'light'; onSignIn: () => void };
type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';
type NetworkState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

function newer(incoming: ExcalidrawElement, current?: ExcalidrawElement) {
  if (!current) return true;
  const a = Number((incoming as any).version) || 0;
  const b = Number((current as any).version) || 0;
  if (a !== b) return a > b;
  return (Number((incoming as any).versionNonce) || 0) > (Number((current as any).versionNonce) || 0);
}

function mergeElements(base: readonly ExcalidrawElement[], updates: readonly ExcalidrawElement[]) {
  const map = new Map(base.map((element) => [element.id, element]));
  let changed = false;
  for (const element of updates) {
    const previous = map.get(element.id);
    if (newer(element, previous)) { map.set(element.id, element); changed = true; }
  }
  return { elements: Array.from(map.values()), changed };
}

function download(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export const MeetWorkspace: React.FC<Props> = ({ profile, theme, onSignIn }) => {
  const [boards, setBoards] = useState<WhiteboardRecord[]>([]);
  const [selected, setSelected] = useState<WhiteboardRecord | null>(null);
  const [elements, setElements] = useState<ExcalidrawElement[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [presence, setPresence] = useState<WhiteboardPresence[]>([]);
  const [cursors, setCursors] = useState<Record<string, WhiteboardPresence>>({});
  const [network, setNetwork] = useState<NetworkState>('disconnected');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [savedAt, setSavedAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [shareMode, setShareMode] = useState<'view' | 'edit'>('edit');
  const [shareUrl, setShareUrl] = useState('');
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const elementsRef = useRef<ExcalidrawElement[]>([]);
  const previousRef = useRef<Map<string, ExcalidrawElement>>(new Map());
  const applyingRemoteRef = useRef(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const canvasTimerRef = useRef<number | undefined>(undefined);
  const cursorTimerRef = useRef<number | undefined>(undefined);
  const cursorQueuedRef = useRef<{ x: number; y: number } | null>(null);
  const channelRef = useRef<ReturnType<typeof whiteboardService.joinRealtime> | null>(null);
  const canvasStateRef = useRef<Record<string, unknown>>({});
  const boardOwner = Boolean(selected && selected.owner_id === profile.id);
  const isSignedIn = profile.id !== 'guest' && Boolean(profile.email);

  const refreshBoards = useCallback(async () => {
    if (!isSignedIn || !supabase) return;
    setBusy(true); setError('');
    try { setBoards(await whiteboardService.listBoards()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load saved boards. Apply the NEXORA MEET migration after backing up Supabase.'); }
    finally { setBusy(false); }
  }, [isSignedIn]);

  useEffect(() => { void refreshBoards(); }, [refreshBoards]);

  const openBoard = useCallback(async (board: WhiteboardRecord, shareToken?: string) => {
    if (shareToken) await whiteboardService.acceptShare(shareToken);
    const fullBoard = await whiteboardService.getBoard(board.id);
    const access = await whiteboardService.getAccess(fullBoard.id, profile.id);
    const data = await whiteboardService.loadElements(fullBoard.id);
    channelRef.current?.close(); channelRef.current = null;
    setSelected(fullBoard); setCanEdit(access.canEdit); setElements(data);
    canvasStateRef.current = fullBoard.canvas_state || {};
    elementsRef.current = data; previousRef.current = new Map(data.map((element) => [element.id, element]));
    setPresence([]); setCursors({}); setNetwork('connecting'); setSaveState('saved'); setError(''); setShareUrl('');
    const url = new URL(window.location.href);
    url.searchParams.set('meetBoard', fullBoard.id);
    if (shareToken) url.searchParams.set('meetShare', shareToken); else url.searchParams.delete('meetShare');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    const recently = JSON.parse(localStorage.getItem(`nexora_meet_recent_${profile.id}`) || '[]') as string[];
    localStorage.setItem(`nexora_meet_recent_${profile.id}`, JSON.stringify([board.id, ...recently.filter((id) => id !== board.id)].slice(0, 12)));
    const handle = whiteboardService.joinRealtime(fullBoard.id, {
      userId: profile.id, displayName: profile.displayName || 'Student', avatarUrl: profile.avatarUrl || '', canEdit: access.canEdit
    }, {
      onElements: (updates, senderId) => {
        if (senderId === profile.id) return;
        const result = mergeElements(elementsRef.current, updates);
        if (!result.changed) return;
        elementsRef.current = result.elements;
        previousRef.current = new Map(result.elements.map((element) => [element.id, element]));
        setElements(result.elements);
        applyingRemoteRef.current = true;
        apiRef.current?.updateScene({ elements: result.elements });
        window.setTimeout(() => { applyingRemoteRef.current = false; }, 0);
        setSaveState('saved');
      },
      onCanvasState: (state) => {
        canvasStateRef.current = state;
        setSelected((current) => current ? { ...current, canvas_state: state } : current);
        applyingRemoteRef.current = true;
        apiRef.current?.updateScene({ appState: state as any });
        window.setTimeout(() => { applyingRemoteRef.current = false; }, 0);
      },
      onCursor: (cursor) => setCursors((current) => ({ ...current, [cursor.userId]: cursor })),
      onPresence: setPresence,
      onStatus: (status) => {
        setNetwork(status);
        if (status === 'connected') {
          void Promise.all([whiteboardService.loadElements(fullBoard.id), whiteboardService.getBoard(fullBoard.id)]).then(([latest, currentBoard]) => {
            const result = mergeElements(elementsRef.current, latest);
            if (result.changed) {
              elementsRef.current = result.elements; previousRef.current = new Map(result.elements.map((element) => [element.id, element]));
              setElements(result.elements); applyingRemoteRef.current = true; apiRef.current?.updateScene({ elements: result.elements });
              window.setTimeout(() => { applyingRemoteRef.current = false; }, 0);
            }
            canvasStateRef.current = currentBoard.canvas_state || {};
            setSelected(currentBoard);
            apiRef.current?.updateScene({ appState: canvasStateRef.current as any });
          }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not recover the latest board state.'));
        }
      }
    });
    channelRef.current = handle;
  }, [profile.id, profile.displayName, profile.avatarUrl]);

  useEffect(() => {
    if (!isSignedIn) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get('meetBoard');
    const token = url.searchParams.get('meetShare') || undefined;
    if (!id || selected?.id === id) return;
    void (async () => {
      if (token) await whiteboardService.acceptShare(token);
      const board = await whiteboardService.getBoard(id);
      await openBoard(board);
    })().catch((cause) => setError(cause instanceof Error ? cause.message : 'This shared board is not available to your account.'));
  }, [isSignedIn, selected?.id, openBoard]);

  useEffect(() => () => {
    channelRef.current?.close();
    window.clearTimeout(saveTimerRef.current);
    window.clearTimeout(canvasTimerRef.current);
    window.clearTimeout(cursorTimerRef.current);
  }, []);

  const persist = useCallback((boardId: string, changed: ExcalidrawElement[]) => {
    if (!changed.length) return;
    setSaveState('unsaved');
    let realtimeBatch: ExcalidrawElement[] = [];
    for (const element of changed) {
      const nextBatch = [...realtimeBatch, element];
      if (new TextEncoder().encode(JSON.stringify(nextBatch)).length > 200_000) {
        if (!realtimeBatch.length) { setSaveState('error'); setError('A drawing element is too large to sync. Remove large embedded content and retry.'); return; }
        void channelRef.current?.sendElements(realtimeBatch);
        realtimeBatch = [element];
      } else realtimeBatch = nextBatch;
    }
    if (realtimeBatch.length) void channelRef.current?.sendElements(realtimeBatch);
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      setSaveState('saving');
      try {
        const latest = elementsRef.current;
        const encodedSize = new TextEncoder().encode(JSON.stringify(latest)).length;
        if (encodedSize > 900_000) throw new Error('This board is over the cloud scene limit. Remove large embedded images before saving.');
        for (let index = 0; index < changed.length; index += 100) await whiteboardService.saveElements(boardId, changed.slice(index, index + 100));
        setSaveState('saved'); setSavedAt(new Date().toISOString());
        setBoards((current) => current.map((board) => board.id === boardId ? { ...board, updated_at: new Date().toISOString() } : board));
      } catch (cause) { setSaveState('error'); setError(cause instanceof Error ? cause.message : 'Cloud save failed. Your changes remain on this screen; reconnect and retry.'); }
    }, 750);
  }, []);

  const onSceneChange = useCallback((next: readonly ExcalidrawElement[], appState: any) => {
    const scene = [...next];
    if (applyingRemoteRef.current) { elementsRef.current = scene; previousRef.current = new Map(scene.map((item) => [item.id, item])); return; }
    const nextCanvasState = {
      ...(typeof appState.viewBackgroundColor === 'string' ? { viewBackgroundColor: appState.viewBackgroundColor } : {}),
      ...(typeof appState.gridSize === 'number' || appState.gridSize === null ? { gridSize: appState.gridSize } : {})
    };
    if (JSON.stringify(nextCanvasState) !== JSON.stringify(canvasStateRef.current) && selected && canEdit) {
      canvasStateRef.current = nextCanvasState;
      void channelRef.current?.sendCanvasState(nextCanvasState);
      window.clearTimeout(canvasTimerRef.current);
      canvasTimerRef.current = window.setTimeout(async () => {
        try {
          await whiteboardService.saveCanvasState(selected.id, nextCanvasState);
          setSelected((current) => current?.id === selected.id ? { ...current, canvas_state: nextCanvasState } : current);
        } catch (cause) { setSaveState('error'); setError(cause instanceof Error ? cause.message : 'Board settings could not be saved.'); }
      }, 750);
    }
    const previous = previousRef.current;
    const changed = scene.filter((element) => JSON.stringify(element) !== JSON.stringify(previous.get(element.id)));
    elementsRef.current = scene; previousRef.current = new Map(scene.map((item) => [item.id, item])); setElements(scene);
    if (selected && canEdit && changed.length) persist(selected.id, changed);
  }, [selected, canEdit, persist]);

  const createBoard = async () => {
    setBusy(true); setError('');
    try { const board = await whiteboardService.createBoard(profile.id); await refreshBoards(); await openBoard(board); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create a board.'); }
    finally { setBusy(false); }
  };

  const closeBoard = () => {
    channelRef.current?.close(); channelRef.current = null;
    window.clearTimeout(saveTimerRef.current);
    setSelected(null); setElements(null); setPresence([]); setCursors({}); setNetwork('disconnected'); setShareUrl(''); setError('');
    const url = new URL(window.location.href); url.searchParams.delete('meetBoard'); url.searchParams.delete('meetShare');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    void refreshBoards();
  };

  const rename = async (board: WhiteboardRecord) => {
    const title = window.prompt('Board title', board.title);
    if (!title?.trim()) return;
    try { await whiteboardService.renameBoard(board.id, title); setBoards((current) => current.map((item) => item.id === board.id ? { ...item, title: title.trim().slice(0, 120) } : item)); if (selected?.id === board.id) setSelected({ ...board, title: title.trim().slice(0, 120) }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not rename this board.'); }
  };

  const removeBoard = async (board: WhiteboardRecord) => {
    if (!window.confirm(`Delete “${board.title}” and its saved drawing? This cannot be undone.`)) return;
    try { await whiteboardService.deleteBoard(board.id); setBoards((current) => current.filter((item) => item.id !== board.id)); if (selected?.id === board.id) closeBoard(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete this board.'); }
  };

  const duplicate = async (board: WhiteboardRecord) => {
    setBusy(true);
    try { const copy = await whiteboardService.duplicateBoard(board, profile.id); await refreshBoards(); await openBoard(copy); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not duplicate this board.'); }
    finally { setBusy(false); }
  };

  const makeShareLink = async () => {
    if (!selected || !boardOwner) return;
    try {
      const token = await whiteboardService.setSharing(selected.id, true, shareMode === 'edit');
      if (!token) throw new Error('Could not create the share link.');
      const url = new URL(window.location.href); url.searchParams.set('meetBoard', selected.id); url.searchParams.set('meetShare', token);
      const link = url.toString();
      setShareUrl(link);
      await navigator.clipboard.writeText(link).catch(() => setError('The sign-in protected link is ready below; clipboard access was unavailable.'));
      setSelected((current) => current ? { ...current, share_enabled: true, share_can_edit: shareMode === 'edit' } : current);
      setBoards((current) => current.map((board) => board.id === selected.id ? { ...board, share_enabled: true, share_can_edit: shareMode === 'edit' } : board));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create a share link.'); }
  };

  const disableSharing = async () => {
    if (!selected || !boardOwner) return;
    try { await whiteboardService.setSharing(selected.id, false); setShareUrl(''); setSelected((current) => current ? { ...current, share_enabled: false } : current); setBoards((current) => current.map((board) => board.id === selected.id ? { ...board, share_enabled: false } : board)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not revoke this share link.'); }
  };

  const retrySave = async () => {
    if (!selected || !canEdit) return;
    setSaveState('saving'); setError('');
    try {
      const scene = elementsRef.current;
      if (new TextEncoder().encode(JSON.stringify(scene)).length > 900_000) throw new Error('This board is over the cloud scene limit. Remove large embedded content before saving.');
      for (let index = 0; index < scene.length; index += 100) await whiteboardService.saveElements(selected.id, scene.slice(index, index + 100));
      await whiteboardService.saveCanvasState(selected.id, canvasStateRef.current);
      setSaveState('saved'); setSavedAt(new Date().toISOString());
    } catch (cause) { setSaveState('error'); setError(cause instanceof Error ? cause.message : 'Cloud save failed.'); }
  };

  const exportScene = async (kind: 'png' | 'svg' | 'json' | 'pdf') => {
    const api = apiRef.current;
    if (!api || !selected) return;
    const sceneElements = api.getSceneElements();
    const appState = api.getAppState();
    const files = api.getFiles();
    const base = selected.title.trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'NEXORA-board';
    try {
      const pdfWindow = kind === 'pdf' ? window.open('', '_blank') : null;
      if (kind === 'pdf' && !pdfWindow) throw new Error('Allow pop-ups to print or save as PDF.');
      if (kind === 'png') {
        const blob = await exportToBlob({ elements: sceneElements, appState, files, mimeType: 'image/png', exportPadding: 24 }); download(blob, `${base}.png`);
      } else if (kind === 'svg') {
        const svg = await exportToSvg({ elements: sceneElements, appState, files, exportPadding: 24 });
        download(new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
      } else if (kind === 'json') {
        const json = serializeAsJSON(sceneElements, appState, files, 'local');
        download(new Blob([json], { type: 'application/json' }), `${base}.excalidraw`);
      } else {
        const svg = await exportToSvg({ elements: sceneElements, appState, files, exportPadding: 24 });
        pdfWindow!.document.write(`<!doctype html><html><head><title>${base}</title><style>@page{margin:12mm}html,body{margin:0;background:#fff}body{display:grid;place-items:center;min-height:100vh}svg{width:100%;height:auto;max-height:96vh;object-fit:contain}@media print{body{min-height:0}svg{max-height:unset}}</style></head><body>${svg.outerHTML}<script>window.onload=()=>setTimeout(()=>window.print(),250)</script></body></html>`);
        pdfWindow!.document.close();
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : `Could not export ${kind.toUpperCase()}.`); }
  };

  const filtered = useMemo(() => boards.filter((board) => board.title.toLowerCase().includes(query.trim().toLowerCase())), [boards, query]);
  const owned = filtered.filter((board) => board.owner_id === profile.id);
  const shared = filtered.filter((board) => board.owner_id !== profile.id);
  const recentIds = useMemo(() => {
    try { return JSON.parse(localStorage.getItem(`nexora_meet_recent_${profile.id}`) || '[]') as string[]; } catch { return []; }
  }, [boards, profile.id]);
  const recent = filtered.filter((board) => recentIds.includes(board.id));
  const saveLabel = saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? (savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'All changes saved') : saveState === 'error' ? 'Save failed' : 'Unsaved changes';

  if (!isSignedIn) return <section className="mx-auto max-w-3xl rounded-3xl border border-slate-800 bg-slate-900/70 p-8 text-center shadow-xl sm:p-12">
    <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-cyan-400/10 text-cyan-300"><Pencil size={26} /></div>
    <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">NEXORA MEET</p><h1 className="mt-3 text-2xl font-bold text-white">Your shared classroom canvas</h1>
    <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-400">Sign in with your NEXORA Google account to create boards, continue your work, or open a board shared with you.</p>
    <button onClick={onSignIn} className="mt-7 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-200">Sign in to NEXORA</button>
  </section>;

  if (selected && elements) return <section className="flex min-h-[calc(100dvh-11rem)] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-3 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <button title="Back to board library" aria-label="Back to board library" onClick={closeBoard} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"><ArrowLeft size={18} /></button>
        <div className="min-w-0"><div className="flex items-center gap-2"><h1 className="max-w-[45vw] truncate text-sm font-bold text-white sm:text-base">{selected.title}</h1>{!canEdit && <span className="flex items-center gap-1 rounded-full bg-slate-800 px-2 py-1 text-[10px] text-slate-300"><LockKeyhole size={11} /> Viewer</span>}</div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400"><span className={`h-1.5 w-1.5 rounded-full ${network === 'connected' ? 'bg-emerald-400' : network === 'error' ? 'bg-rose-400' : 'bg-amber-400'}`} />{network === 'connected' ? 'Live collaboration' : network === 'reconnecting' ? 'Reconnecting…' : network === 'error' ? 'Realtime unavailable' : 'Connecting…'}<span className="text-slate-600">·</span><span>{saveLabel}</span></div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="hidden items-center -space-x-2 sm:flex" aria-label={`${presence.length} participants online`}>{presence.slice(0, 4).map((user) => <div key={user.userId} title={`${user.displayName}${user.canEdit ? '' : ' (viewer)'}`} className="grid h-7 w-7 place-items-center overflow-hidden rounded-full border-2 border-slate-900 bg-cyan-900 text-[10px] font-bold text-cyan-100">{user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : user.displayName.slice(0, 1).toUpperCase()}</div>)}<span className="ml-3 flex items-center gap-1 text-[10px] text-slate-400"><Users size={12} />{presence.length}</span></div>
        {boardOwner && <><select aria-label="Link permission" value={shareMode} onChange={(event) => setShareMode(event.target.value as 'view' | 'edit')} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-[11px] text-slate-300"><option value="edit">Link: can edit</option><option value="view">Link: view only</option></select><button onClick={() => void makeShareLink()} title="Create and copy a sign-in protected share link" className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300"><Share2 size={14} />Share</button>{selected.share_enabled && <button onClick={() => void disableSharing()} title="Revoke this link and link-granted access" className="rounded-lg border border-rose-900/70 px-2.5 py-2 text-[11px] text-rose-300 hover:bg-rose-950/40">Revoke</button>}</>}
        {saveState === 'error' && <button onClick={() => void retrySave()} className="rounded-lg border border-amber-700/60 px-2.5 py-2 text-[11px] text-amber-200 hover:bg-amber-950/40">Retry save</button>}
        <ExportMenu onExport={exportScene} />
      </div>
    </header>
    {error && <div role="alert" className="mx-3 mt-3 flex items-start justify-between gap-2 rounded-xl border border-amber-700/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
    {shareUrl && <div className="mx-3 mt-3 flex items-center gap-2 rounded-xl border border-cyan-900/50 bg-cyan-950/30 px-3 py-2 text-xs text-cyan-100"><Check size={14} /><span className="min-w-0 flex-1 truncate">Sign-in protected link copied: {shareUrl}</span><button onClick={() => void navigator.clipboard.writeText(shareUrl)} aria-label="Copy share link" className="rounded p-1 hover:bg-slate-800"><Clipboard size={14} /></button></div>}
    <div className="relative min-h-[560px] flex-1 bg-white" onPointerMove={(event) => {
      if (!channelRef.current) return;
      const box = event.currentTarget.getBoundingClientRect();
      cursorQueuedRef.current = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
      if (!cursorTimerRef.current) cursorTimerRef.current = window.setTimeout(() => {
        const point = cursorQueuedRef.current; cursorTimerRef.current = undefined;
        if (point) void channelRef.current?.sendCursor(point.x, point.y);
      }, 120);
    }}>
      <Excalidraw key={selected.id} theme={theme} viewModeEnabled={!canEdit} UIOptions={{ tools: { image: false } }} initialData={{ elements, appState: { viewBackgroundColor: String(canvasStateRef.current.viewBackgroundColor || (theme === 'dark' ? '#17191f' : '#ffffff')), ...(typeof canvasStateRef.current.gridSize === 'number' ? { gridSize: canvasStateRef.current.gridSize } : {}) } }} excalidrawAPI={(api) => { apiRef.current = api; }} onChange={(next, appState) => onSceneChange(next, appState)} />
      {Object.values(cursors).filter((cursor) => cursor.cursor).map((cursor) => <span key={cursor.userId} className="pointer-events-none absolute z-10 rounded bg-cyan-800/90 px-2 py-1 text-[10px] text-white shadow" style={{ left: `${(cursor.cursor?.x || 0) * 100}%`, top: `${(cursor.cursor?.y || 0) * 100}%` }}>{cursor.displayName}</span>)}
    </div>
    <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-4 py-2 text-[10px] text-slate-500"><span>{canEdit ? 'Editable scene · changes autosave to your NEXORA account' : 'View only · ask the board owner for edit access'} · Images disabled until storage quota and access are reviewed</span><span>Tables: not available in Excalidraw</span></footer>
  </section>;

  return <section className="space-y-6">
    <div className="relative overflow-hidden rounded-3xl border border-cyan-900/40 bg-gradient-to-br from-slate-900 via-slate-950 to-cyan-950/60 px-6 py-7 shadow-xl sm:px-9 sm:py-9">
      <div className="absolute -right-10 -top-16 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="relative flex flex-wrap items-end justify-between gap-5"><div><div className="flex items-center gap-2 text-cyan-300"><Pencil size={15} /><span className="text-xs font-bold uppercase tracking-[0.24em]">NEXORA MEET</span></div><h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">Ideas work better together.</h1><p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">A shared, editable classroom whiteboard for your NEXORA community.</p></div><button disabled={busy} onClick={() => void createBoard()} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-cyan-950/30 hover:bg-cyan-200 disabled:opacity-60"><Plus size={17} />Create a board</button></div>
      <div className="relative mt-6 flex flex-wrap gap-2 text-[11px] text-slate-300"><span className="rounded-full border border-slate-700 bg-slate-950/50 px-3 py-1.5">Editable Excalidraw canvas</span><span className="rounded-full border border-slate-700 bg-slate-950/50 px-3 py-1.5">Live presence and drawing sync</span><span className="rounded-full border border-amber-800/50 bg-amber-950/30 px-3 py-1.5 text-amber-200">No video in Stage 1</span></div>
    </div>
    {!supabase && <div className="rounded-xl border border-amber-700/50 bg-amber-950/40 p-4 text-sm text-amber-100">Configure Supabase to save boards across devices. Your NEXORA session is unchanged.</div>}
    {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-amber-700/50 bg-amber-950/40 px-4 py-3 text-xs leading-5 text-amber-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="text-lg font-bold text-white">Your boards</h2><p className="mt-1 text-xs text-slate-400">Private work stays yours. Shared boards follow their owner’s permissions.</p></div><label className="flex w-full items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2.5 sm:w-64"><Search size={15} className="text-slate-500" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your boards" className="w-full bg-transparent text-xs text-white outline-none placeholder:text-slate-500" /></label></div>
    {busy && !boards.length ? <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-400"><Loader2 className="animate-spin" size={16} />Loading saved boards…</div> : !boards.length ? <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-9 text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-800 text-cyan-300"><Pencil size={22} /></div><h3 className="mt-4 font-bold text-white">No saved boards yet</h3><p className="mt-2 text-xs text-slate-400">Create a board to start sketching, diagramming or planning with classmates.</p><button onClick={() => void createBoard()} className="mt-5 rounded-lg bg-cyan-300 px-4 py-2.5 text-xs font-bold text-slate-950">Create your first board</button></div> : <>
      {recent.length > 0 && <BoardSection title="Recently opened" boards={recent} profileId={profile.id} onOpen={(board) => void openBoard(board)} onRename={(board) => void rename(board)} onDelete={(board) => void removeBoard(board)} onDuplicate={(board) => void duplicate(board)} />}
      <BoardSection title="My saved boards" boards={owned} profileId={profile.id} onOpen={(board) => void openBoard(board)} onRename={(board) => void rename(board)} onDelete={(board) => void removeBoard(board)} onDuplicate={(board) => void duplicate(board)} />
      <BoardSection title="Shared with me" boards={shared} profileId={profile.id} onOpen={(board) => void openBoard(board)} onRename={(board) => void rename(board)} onDelete={(board) => void removeBoard(board)} onDuplicate={(board) => void duplicate(board)} />
      {!filtered.length && <p className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-center text-xs text-slate-400">No board titles match “{query}”.</p>}
    </>}
  </section>;
};

function ExportMenu({ onExport }: { onExport: (kind: 'png' | 'svg' | 'json' | 'pdf') => void }) {
  const [open, setOpen] = useState(false);
  return <div className="relative"><button onClick={() => setOpen((value) => !value)} aria-expanded={open} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"><Download size={14} />Export</button>{open && <div className="absolute right-0 top-full z-20 mt-2 grid min-w-40 overflow-hidden rounded-xl border border-slate-700 bg-slate-950 p-1 shadow-2xl">{([['png','PNG image'],['svg','SVG vector'],['json','Editable scene'],['pdf','Print / Save PDF']] as const).map(([kind,label]) => <button key={kind} onClick={() => { setOpen(false); onExport(kind); }} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-slate-200 hover:bg-slate-800">{kind === 'png' ? <Image size={14} /> : kind === 'pdf' ? <Printer size={14} /> : kind === 'svg' ? <FileText size={14} /> : <FileJson2 size={14} />}{label}</button>)}</div>}</div>;
}

function BoardSection({ title, boards, profileId, onOpen, onRename, onDelete, onDuplicate }: {
  title: string; boards: WhiteboardRecord[]; profileId: string; onOpen: (board: WhiteboardRecord) => void;
  onRename: (board: WhiteboardRecord) => void; onDelete: (board: WhiteboardRecord) => void; onDuplicate: (board: WhiteboardRecord) => void;
}) {
  if (!boards.length) return null;
  return <div className="space-y-3"><h3 className="text-sm font-bold text-slate-200">{title}<span className="ml-2 text-xs font-normal text-slate-500">{boards.length}</span></h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{boards.map((board) => {
    const owner = board.owner_id === profileId;
    return <article key={board.id} className="group rounded-2xl border border-slate-800 bg-slate-900/75 p-4 transition hover:border-cyan-900 hover:bg-slate-900"><div className="flex items-start justify-between gap-3"><button onClick={() => onOpen(board)} className="min-w-0 flex-1 text-left"><div className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-cyan-400/10 text-cyan-300"><Pencil size={19} /></div><h4 className="truncate text-sm font-bold text-white group-hover:text-cyan-200">{board.title}</h4><p className="mt-1 text-[11px] text-slate-500">{owner ? board.share_enabled ? 'Shared by link' : 'Private · only you' : 'Shared with you'} · Updated {new Date(board.updated_at).toLocaleDateString()}</p></button><button title="Open board" onClick={() => onOpen(board)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><ExternalLink size={15} /></button></div><div className="mt-4 flex gap-1 border-t border-slate-800 pt-3"><button onClick={() => onOpen(board)} className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700">Open board</button><button title="Duplicate into your boards" onClick={() => onDuplicate(board)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><Copy size={14} /></button>{owner && <><button title="Rename" onClick={() => onRename(board)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><Pencil size={14} /></button><button title="Delete" onClick={() => onDelete(board)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-950/60 hover:text-rose-300"><Trash2 size={14} /></button></>}</div></article>;
  })}</div></div>;
}
