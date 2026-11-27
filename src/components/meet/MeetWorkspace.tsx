import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw, convertToExcalidrawElements, exportToBlob, exportToSvg, serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import '@excalidraw/excalidraw/index.css';
import { ArrowLeft, Check, Clipboard, Code2, Copy, Download, ExternalLink, FileJson2, FileText, Image, Loader2, LockKeyhole, Pencil, Plus, Printer, Search, Share2, Table2, Trash2, Users, X, Eraser, MousePointer2 } from 'lucide-react';
import type { UserProfile } from '../../types';
import { supabase } from '../../services/supabase';
import { whiteboardService, type WhiteboardPresence, type WhiteboardRecord } from '../../services/whiteboards';
import { smartBoardLocal, type LocalCloudDraft, type LocalSmartBoard } from '../../services/smartBoardLocal';

type Props = { profile: UserProfile; theme: 'dark' | 'light'; onSignIn: () => void; classroomBoardId?: string; classroomShareToken?: string; classroomCanEdit?: boolean; classroomId?: string; meetingId?: string };
type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';
type NetworkState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';
type BoardInsertDialog = { kind: 'equation' | 'code' | 'table' | 'rename'; title?: string };
const LOCAL_EXCALIDRAW_UI_OPTIONS = { tools: { image: true } };
const CLOUD_EXCALIDRAW_UI_OPTIONS = { tools: { image: false } };
const BOARD_COLORS = ['#111827', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0284c7', '#4f46e5', '#9333ea'];
const StableExcalidraw = React.memo(Excalidraw);

function newer(incoming: ExcalidrawElement, current?: ExcalidrawElement) {
  if (!current) return true;
  const a = Number((incoming as any).version) || 0;
  const b = Number((current as any).version) || 0;
  if (a !== b) return a > b;
  return (Number((incoming as any).versionNonce) || 0) > (Number((current as any).versionNonce) || 0);
}

function mergeElements(base: readonly ExcalidrawElement[], updates: readonly ExcalidrawElement[], acceptLiveShape = false) {
  const map = new Map(base.map((element) => [element.id, element]));
  let changed = false;
  for (const element of updates) {
    const previous = map.get(element.id);
    const sameRevisionLiveUpdate = acceptLiveShape && previous
      && Number((element as any).version) === Number((previous as any).version)
      && Number((element as any).versionNonce) === Number((previous as any).versionNonce)
      && JSON.stringify(element) !== JSON.stringify(previous);
    if (newer(element, previous) || sameRevisionLiveUpdate) { map.set(element.id, element); changed = true; }
  }
  return { elements: Array.from(map.values()), changed };
}

function download(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function readableEquation(latex: string): string {
  const symbols: Record<string, string> = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π',
    sigma: 'σ', phi: 'φ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Sigma: 'Σ', Omega: 'Ω',
    times: '×', cdot: '·', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', approx: '≈',
    infty: '∞', sum: '∑', prod: '∏', int: '∫', partial: '∂', nabla: '∇', therefore: '∴'
  };
  const superscript: Record<string, string> = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','+':'⁺','-':'⁻','n':'ⁿ','i':'ⁱ' };
  const subscript: Record<string, string> = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉','+':'₊','-':'₋','i':'ᵢ','n':'ₙ' };
  let result = latex.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\([A-Za-z]+)/g, (_, name: string) => symbols[name] || name)
    .replace(/\^\{?([^{}\s]+)\}?/g, (_, value: string) => [...value].map((char) => superscript[char] || char).join(''))
    .replace(/_\{?([^{}\s]+)\}?/g, (_, value: string) => [...value].map((char) => subscript[char] || char).join(''));
  return result.replace(/[{}]/g, '').replace(/\\,/g, ' ').trim();
}

export const MeetWorkspace: React.FC<Props> = ({ profile, theme, onSignIn, classroomBoardId, classroomShareToken, classroomCanEdit, classroomId, meetingId }) => {
  const [boards, setBoards] = useState<WhiteboardRecord[]>([]);
  const [localBoards, setLocalBoards] = useState<LocalSmartBoard[]>([]);
  const [localSelected, setLocalSelected] = useState<LocalSmartBoard | null>(null);
  const [cloudDraft, setCloudDraft] = useState<LocalCloudDraft | null>(null);
  const [showCloudBoards, setShowCloudBoards] = useState(false);
  const [pendingCollaborationId, setPendingCollaborationId] = useState(() => {
    try {
      const pending = JSON.parse(sessionStorage.getItem('nexora_smart_board_pending_collaboration') || 'null') as { id?: string; createdAt?: number } | null;
      return pending?.id && Number.isFinite(pending.createdAt) && Date.now() - Number(pending.createdAt) < 15 * 60_000 ? pending.id : '';
    } catch { return ''; }
  });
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
  const [insertDialog, setInsertDialog] = useState<BoardInsertDialog | null>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [tableSize, setTableSize] = useState({ rows: '3', columns: '3' });
  const [boardColor, setBoardColor] = useState('#111827');
  const [boardWidth, setBoardWidth] = useState(2);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const sceneChangeHandlerRef = useRef<(next: readonly ExcalidrawElement[], appState: any, files?: Record<string, unknown>) => void>(() => {});
  const stableSceneChange = useCallback((next: readonly ExcalidrawElement[], appState: any, files?: Record<string, unknown>) => sceneChangeHandlerRef.current(next, appState, files), []);
  const bindExcalidrawApi = useCallback((api: ExcalidrawImperativeAPI) => { apiRef.current = api; }, []);
  const setBoardTool = (type: 'freedraw' | 'eraser' | 'selection') => apiRef.current?.setActiveTool({ type } as any);
  const setBoardStroke = (color: string, width = boardWidth) => {
    setBoardColor(color); setBoardWidth(width);
    apiRef.current?.updateScene({ appState: { currentItemStrokeColor: color, currentItemStrokeWidth: width } as any });
  };
  const elementsRef = useRef<ExcalidrawElement[]>([]);
  // Excalidraw can mutate a free-draw element's points in place while the
  // pointer moves. Keep detached fingerprints so those changes remain visible
  // to the diff and get broadcast after the first point.
  const previousRef = useRef<Map<string, string>>(new Map());
  const applyingRemoteRef = useRef(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const pendingCloudSaveRef = useRef<Map<string, Map<string, ExcalidrawElement>>>(new Map());
  const activeCloudBoardIdRef = useRef<string | null>(null);
  const canvasTimerRef = useRef<number | undefined>(undefined);
  const cursorTimerRef = useRef<number | undefined>(undefined);
  const cursorQueuedRef = useRef<{ x: number; y: number } | null>(null);
  const channelRef = useRef<ReturnType<typeof whiteboardService.joinRealtime> | null>(null);
  const openBoardGenerationRef = useRef(0);
  const canvasStateRef = useRef<Record<string, unknown>>({});
  const localSaveTimerRef = useRef<number | undefined>(undefined);
  const pendingLocalSceneRef = useRef<LocalSmartBoard | null>(null);
  const boardOwner = Boolean(selected && selected.owner_id === profile.id);
  const isSignedIn = profile.id !== 'guest' && Boolean(profile.email);
  const localInitialData = useMemo(() => localSelected ? ({
    elements,
    appState: { viewBackgroundColor: String(localSelected.appState.viewBackgroundColor || '#ffffff'), ...(typeof localSelected.appState.gridSize === 'number' ? { gridSize: localSelected.appState.gridSize } : {}) },
    files: localSelected.files as any
  }) : undefined, [localSelected?.id]);
  const cloudInitialData = useMemo(() => selected ? ({
    elements,
    appState: { viewBackgroundColor: String(canvasStateRef.current.viewBackgroundColor || (theme === 'dark' ? '#17191f' : '#ffffff')), ...(typeof canvasStateRef.current.gridSize === 'number' ? { gridSize: canvasStateRef.current.gridSize } : {}) },
    files: cloudDraft?.files as any
  }) : undefined, [selected?.id]);

  const refreshLocalBoards = useCallback(async () => setLocalBoards(await smartBoardLocal.list()), []);

  const refreshBoards = useCallback(async () => {
    if (!isSignedIn || !supabase) return;
    setBusy(true); setError('');
    try { setBoards(await whiteboardService.listBoards()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load saved boards. Apply the NEXORA MEET migration after backing up Supabase.'); }
    finally { setBusy(false); }
  }, [isSignedIn]);

  const flushCloudSave = useCallback(async (boardId: string) => {
    const pending = pendingCloudSaveRef.current.get(boardId);
    if (!pending?.size) return;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = undefined;
    const batch = Array.from(pending.values());
    if (import.meta.env.DEV) console.info('[NEXORA-BOARD-SAVE]', JSON.stringify({ event: 'start', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId, elementCount: batch.length }));
    if (activeCloudBoardIdRef.current === boardId) setSaveState('saving');
    try {
      for (let index = 0; index < batch.length; index += 100) {
        await whiteboardService.saveElements(boardId, batch.slice(index, index + 100));
      }
      for (const element of batch) if (pending.get(element.id) === element) pending.delete(element.id);
      if (!pending.size) pendingCloudSaveRef.current.delete(boardId);
      if (activeCloudBoardIdRef.current === boardId) {
        setSaveState('saved'); setSavedAt(new Date().toISOString());
        setBoards((current) => current.map((board) => board.id === boardId ? { ...board, updated_at: new Date().toISOString() } : board));
      }
      if (import.meta.env.DEV) console.info('[NEXORA-BOARD-SAVE]', JSON.stringify({ event: 'complete', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId, savedCount: batch.length, remainingCount: pending.size }));
      if (pending.size && activeCloudBoardIdRef.current === boardId) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(() => void flushCloudSave(boardId), 0);
      }
    } catch (cause) {
      if (import.meta.env.DEV) console.warn('[NEXORA-BOARD-SAVE]', JSON.stringify({ event: 'failed', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId, message: cause instanceof Error ? cause.message : 'Cloud save failed.' }));
      if (activeCloudBoardIdRef.current === boardId) {
        setSaveState('error'); setError(cause instanceof Error ? cause.message : 'Cloud save failed. Your changes remain queued for retry.');
      }
    }
  }, [profile.id, classroomId]);

  const scheduleCloudSave = useCallback((boardId: string) => {
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => void flushCloudSave(boardId), 750);
  }, [flushCloudSave]);

  useEffect(() => { void refreshLocalBoards(); }, [refreshLocalBoards]);
  useEffect(() => { if (isSignedIn && showCloudBoards) void refreshBoards(); }, [isSignedIn, showCloudBoards, refreshBoards]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    console.info('[NEXORA-BOARD]', JSON.stringify({ event: 'component-mounted', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId: classroomBoardId || null }));
    return () => console.info('[NEXORA-BOARD]', JSON.stringify({ event: 'component-unmounted', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId: classroomBoardId || null }));
  }, [profile.id, classroomId, classroomBoardId]);

  const openLocalBoard = useCallback(async (id: string) => {
    const generation = ++openBoardGenerationRef.current;
    const previousBoardId = activeCloudBoardIdRef.current;
    if (previousBoardId) await flushCloudSave(previousBoardId);
    const board = await smartBoardLocal.get(id);
    if (generation !== openBoardGenerationRef.current) return;
    if (!board) { setError('This local board could not be recovered from this browser.'); return; }
    channelRef.current?.close(); channelRef.current = null;
    activeCloudBoardIdRef.current = null;
    setSelected(null); setCloudDraft(null); setLocalSelected(board); setCanEdit(true); setElements(board.elements || []);
    elementsRef.current = board.elements || [];
    previousRef.current = new Map(elementsRef.current.map((element) => [element.id, JSON.stringify(element)]));
    canvasStateRef.current = board.appState || {};
    setPresence([]); setCursors({}); setNetwork('disconnected'); setSaveState('saved'); setError(''); setShareUrl('');
    const url = new URL(window.location.href);
    url.searchParams.set('smartBoard', board.id); url.searchParams.delete('meetBoard'); url.searchParams.delete('meetShare');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, [flushCloudSave]);

  const createLocalBoard = async () => {
    setBusy(true); setError('');
    try {
      const board = await smartBoardLocal.create();
      await refreshLocalBoards();
      await openLocalBoard(board.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create a local board.'); }
    finally { setBusy(false); }
  };

  const openCloudBoards = () => {
    setShowCloudBoards(true);
    if (!isSignedIn) onSignIn();
  };

  const renameLocalBoard = async (board: LocalSmartBoard, title = dialogValue) => {
    if (!title.trim()) return;
    const updated = await smartBoardLocal.rename(board.id, title);
    setLocalBoards((current) => [updated, ...current.filter((item) => item.id !== updated.id)]);
    if (localSelected?.id === updated.id) {
      setLocalSelected(updated);
      await smartBoardLocal.save({ ...updated, elements: elementsRef.current, appState: canvasStateRef.current, files: apiRef.current?.getFiles() || updated.files });
    }
    setInsertDialog(null);
  };

  const duplicateLocalBoard = async (board: LocalSmartBoard) => {
    const copy = await smartBoardLocal.duplicate(board.id);
    await refreshLocalBoards();
    await openLocalBoard(copy.id);
  };

  const deleteLocalBoard = async (board: LocalSmartBoard) => {
    if (!window.confirm(`Delete “${board.title}” from this browser? This cannot be undone.`)) return;
    await smartBoardLocal.delete(board.id);
    setLocalBoards((current) => current.filter((item) => item.id !== board.id));
    if (localSelected?.id === board.id) closeBoard();
  };

  const openBoard = useCallback(async (board: WhiteboardRecord, shareToken?: string, classroomEdit?: boolean) => {
    const generation = ++openBoardGenerationRef.current;
    const previousBoardId = activeCloudBoardIdRef.current;
    if (previousBoardId) await flushCloudSave(previousBoardId);
    // Classroom access is authorized by the authenticated classroom membership
    // and the database RLS predicate. A classroom presentation token can be
    // rotated/revoked independently and must not block in-class access.
    if (shareToken && !classroomId) await whiteboardService.acceptShare(shareToken);
    const fullBoard = await whiteboardService.getBoard(board.id);
    const access = await whiteboardService.getAccess(fullBoard.id, profile.id);
    if (typeof classroomEdit === 'boolean') access.canEdit = classroomEdit;
    const [cloudElements, cachedDraft] = await Promise.all([
      whiteboardService.loadElements(fullBoard.id), smartBoardLocal.getCloudDraft(fullBoard.id)
    ]);
    const data = cachedDraft ? mergeElements(cloudElements, cachedDraft.elements).elements : cloudElements;
    await whiteboardService.prepareRealtimeAuth(profile.id);
    if (generation !== openBoardGenerationRef.current) return;
    channelRef.current?.close(); channelRef.current = null;
    activeCloudBoardIdRef.current = fullBoard.id;
    if (pendingCloudSaveRef.current.get(fullBoard.id)?.size) scheduleCloudSave(fullBoard.id);
    setLocalSelected(null); setCloudDraft(cachedDraft || null); setSelected(fullBoard); setCanEdit(access.canEdit); setElements(data);
    canvasStateRef.current = cachedDraft && Date.parse(cachedDraft.updated_at) > Date.parse(fullBoard.updated_at)
      ? cachedDraft.appState : fullBoard.canvas_state || {};
    elementsRef.current = data; previousRef.current = new Map(data.map((element) => [element.id, JSON.stringify(element)]));
    if (import.meta.env.DEV) console.info('[NEXORA-SESSION]', JSON.stringify({ event: 'scene-restored', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId: fullBoard.id, source: cachedDraft ? 'cloud-plus-local-draft' : 'cloud', elementCount: data.length }));
    setPresence([]); setCursors({}); setNetwork('connecting'); setSaveState(cachedDraft ? 'unsaved' : 'saved'); setError(''); setShareUrl('');
    const url = new URL(window.location.href);
    url.searchParams.set('meetBoard', fullBoard.id);
    url.searchParams.delete('smartBoard');
    if (classroomId) {
      // The classroom route restores its active presentation after refresh;
      // don't turn its private presentation token into a standalone share URL.
      url.searchParams.delete('meetBoard');
      url.searchParams.delete('meetShare');
    } else {
      if (shareToken) url.searchParams.set('meetShare', shareToken); else url.searchParams.delete('meetShare');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    const recently = JSON.parse(localStorage.getItem(`nexora_meet_recent_${profile.id}`) || '[]') as string[];
    localStorage.setItem(`nexora_meet_recent_${profile.id}`, JSON.stringify([board.id, ...recently.filter((id) => id !== board.id)].slice(0, 12)));
    const handle = whiteboardService.joinRealtime(fullBoard.id, {
      userId: profile.id, displayName: profile.displayName || 'Student', avatarUrl: profile.avatarUrl || '', canEdit: access.canEdit
    }, {
      onElements: (updates, senderId) => {
        if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id) return;
        if (senderId === profile.id) return;
        // Excalidraw can extend a free-draw element's points during an active
        // gesture before bumping its version. Realtime order is serialized by
        // the sender, so accept a changed shape at the same revision here.
        const result = mergeElements(elementsRef.current, updates, true);
        if (import.meta.env.DEV) console.info('[NEXORA Smart Board Realtime]', JSON.stringify({ event: 'render-apply', userId: profile.id, classroomId: classroomId || null, meetingId: meetingId || null, boardId: fullBoard.id, senderId, count: updates.length, operationIds: updates.map((element) => element.id), changed: result.changed }));
        if (!result.changed) return;
        elementsRef.current = result.elements;
        previousRef.current = new Map(result.elements.map((element) => [element.id, JSON.stringify(element)]));
        setElements(result.elements);
        applyingRemoteRef.current = true;
        apiRef.current?.updateScene({ elements: result.elements });
        window.setTimeout(() => { applyingRemoteRef.current = false; }, 0);
        setSaveState('saved');
      },
      onCanvasState: (state, senderId) => {
        if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id || senderId === profile.id) return;
        canvasStateRef.current = state;
        setSelected((current) => current ? { ...current, canvas_state: state } : current);
        applyingRemoteRef.current = true;
        apiRef.current?.updateScene({ appState: state as any });
        window.setTimeout(() => { applyingRemoteRef.current = false; }, 0);
      },
      onCursor: (cursor) => { if (generation === openBoardGenerationRef.current && activeCloudBoardIdRef.current === fullBoard.id) setCursors((current) => ({ ...current, [cursor.userId]: cursor })); },
      onPresence: (users) => {
        if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id) return;
        setPresence(users);
        const active = new Set(users.map((user) => user.userId));
        setCursors((current) => Object.fromEntries(Object.entries(current).filter(([userId]) => active.has(userId))));
      },
      onStatus: (status, detail) => {
        if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id) return;
        setNetwork(status);
        if (status === 'connected') setError((current) => current.startsWith('Supabase Realtime is denying this private board channel.') ? '' : current);
        if (status === 'error') {
          const denied = detail?.toLowerCase().includes('unauthorized') && detail.toLowerCase().includes('permissions to read from this channel topic');
          setError(denied
            ? 'Supabase Realtime is denying this private board channel. The existing nexora_meet_private_realtime.sql migration must be applied to the configured Supabase project; RLS must remain enabled. A retry will work after that policy is installed.'
            : `Smart Board realtime could not connect${detail?.toLowerCase().includes('timed out') ? ' before the subscription timeout' : ''}. Your changes are saved locally; use Reconnect to retry.`);
        }
        if (status === 'connected') {
          void Promise.all([whiteboardService.loadElements(fullBoard.id), whiteboardService.getBoard(fullBoard.id), smartBoardLocal.getCloudDraft(fullBoard.id)]).then(async ([latest, currentBoard, draft]) => {
            if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id) return;
            const result = mergeElements(elementsRef.current, latest);
            if (result.changed) {
              elementsRef.current = result.elements; previousRef.current = new Map(result.elements.map((element) => [element.id, JSON.stringify(element)]));
              setElements(result.elements); applyingRemoteRef.current = true; apiRef.current?.updateScene({ elements: result.elements });
              window.setTimeout(() => { applyingRemoteRef.current = false; }, 0);
            }
            if (draft) {
              const cloudById = new Map(latest.map((element) => [element.id, element]));
              const pending = draft.elements.filter((element) => newer(element, cloudById.get(element.id)));
              for (let index = 0; index < pending.length; index += 100) {
                if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id) return;
                await whiteboardService.saveElements(fullBoard.id, pending.slice(index, index + 100));
              }
              const localCanvasIsNewer = Date.parse(draft.updated_at) > Date.parse(currentBoard.updated_at);
              if (localCanvasIsNewer) await whiteboardService.saveCanvasState(fullBoard.id, draft.appState);
              setCloudDraft(draft);
              if (pending.length || localCanvasIsNewer) { setSaveState('saved'); setSavedAt(new Date().toISOString()); }
            }
            if (generation !== openBoardGenerationRef.current || activeCloudBoardIdRef.current !== fullBoard.id) return;
            canvasStateRef.current = draft && Date.parse(draft.updated_at) > Date.parse(currentBoard.updated_at)
              ? draft.appState : currentBoard.canvas_state || {};
            setSelected({ ...currentBoard, canvas_state: canvasStateRef.current });
            apiRef.current?.updateScene({ appState: canvasStateRef.current as any });
            if (import.meta.env.DEV) console.info('[NEXORA Smart Board Realtime]', JSON.stringify({ event: 'snapshot-sync-complete', userId: profile.id, classroomId: classroomId || null, meetingId: meetingId || null, boardId: fullBoard.id, elementCount: latest.length }));
          }).catch((cause) => setError(cause instanceof Error ? `Cloud sync paused; the local draft is preserved. ${cause.message}` : 'Could not recover the latest board state.'));
        }
      }
    }, { classroomId, meetingId });
    channelRef.current = handle;
  }, [profile.id, profile.displayName, profile.avatarUrl, classroomId, meetingId, flushCloudSave, scheduleCloudSave]);

  useEffect(() => {
    if (!isSignedIn || !classroomBoardId) return;
    let cancelled = false;
    void (async () => {
      const board = await whiteboardService.getBoard(classroomBoardId);
      if (!cancelled) await openBoard(board, undefined, classroomCanEdit);
    })().catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not open the classroom Smart Board.'); });
    return () => {
      cancelled = true;
      openBoardGenerationRef.current++;
      channelRef.current?.close(); channelRef.current = null;
    };
  }, [isSignedIn, classroomBoardId, classroomShareToken, classroomCanEdit, openBoard]);

  useEffect(() => {
    if (!isSignedIn || classroomId) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get('meetBoard');
    const token = url.searchParams.get('meetShare') || undefined;
    if (!id || selected?.id === id) return;
    void (async () => {
      if (token) await whiteboardService.acceptShare(token);
      const board = await whiteboardService.getBoard(id);
      await openBoard(board);
    })().catch((cause) => setError(cause instanceof Error ? cause.message : 'This shared board is not available to your account.'));
  }, [isSignedIn, classroomId, selected?.id, openBoard]);

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get('smartBoard');
    if (id && !localSelected) void openLocalBoard(id);
  }, [openLocalBoard, localSelected]);

  useEffect(() => {
    const flushLocal = () => {
      const pending = pendingLocalSceneRef.current;
      if (pending) { pendingLocalSceneRef.current = null; void smartBoardLocal.save(pending); }
    };
    window.addEventListener('pagehide', flushLocal);
    return () => {
      flushLocal(); window.removeEventListener('pagehide', flushLocal);
      channelRef.current?.close();
      window.clearTimeout(saveTimerRef.current);
      window.clearTimeout(canvasTimerRef.current);
      window.clearTimeout(cursorTimerRef.current);
      window.clearTimeout(localSaveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isSignedIn || !pendingCollaborationId) return;
    const id = pendingCollaborationId;
    setPendingCollaborationId('');
    sessionStorage.removeItem('nexora_smart_board_pending_collaboration');
    void (async () => {
      const local = await smartBoardLocal.get(id);
      if (!local) throw new Error('The local board could not be recovered.');
      const cloud = await whiteboardService.createBoard(local.title);
      const scene = local.elements || [];
      for (let index = 0; index < scene.length; index += 100) await whiteboardService.saveElements(cloud.id, scene.slice(index, index + 100));
      await whiteboardService.saveCanvasState(cloud.id, local.appState || {});
      setShowCloudBoards(true);
      await refreshBoards();
      await openBoard(cloud);
    })().catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not start collaboration.'));
  }, [isSignedIn, pendingCollaborationId, profile.id, refreshBoards, openBoard]);

  const persist = useCallback((boardId: string, changed: ExcalidrawElement[]) => {
    if (!changed.length) return;
    if (new TextEncoder().encode(JSON.stringify(elementsRef.current)).length > 900_000) {
      setSaveState('error'); setError('This board is over the cloud scene limit. Remove large embedded content before saving.'); return;
    }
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
    const queue = pendingCloudSaveRef.current.get(boardId) || new Map<string, ExcalidrawElement>();
    for (const element of changed) queue.set(element.id, JSON.parse(JSON.stringify(element)) as ExcalidrawElement);
    pendingCloudSaveRef.current.set(boardId, queue);
    if (import.meta.env.DEV) console.info('[NEXORA-BOARD-SAVE]', JSON.stringify({ event: 'queue', userId: profile.id, classroomId: classroomId || null, liveSessionId: classroomId || null, boardId, changedCount: changed.length, queuedCount: queue.size }));
    scheduleCloudSave(boardId);
  }, [scheduleCloudSave, profile.id, classroomId]);

  const persistLocal = useCallback((board: LocalSmartBoard) => {
    const updated = { ...board, updated_at: new Date().toISOString() };
    pendingLocalSceneRef.current = updated;
    setLocalSelected(updated);
    setSaveState('unsaved');
    window.clearTimeout(localSaveTimerRef.current);
    localSaveTimerRef.current = window.setTimeout(() => {
      const pending = pendingLocalSceneRef.current;
      if (!pending) return;
      setSaveState('saving');
      void smartBoardLocal.save(pending).then(() => {
        pendingLocalSceneRef.current = null;
        setLocalBoards((current) => [pending, ...current.filter((item) => item.id !== pending.id)]);
        setSaveState('saved'); setSavedAt(new Date().toISOString());
      }).catch(() => { setSaveState('error'); setError('This board could not be saved in local browser storage.'); });
    }, 300);
  }, []);

  const onSceneChange = useCallback((next: readonly ExcalidrawElement[], appState: any, changedFiles?: Record<string, unknown>) => {
    const scene = [...next];
    if (applyingRemoteRef.current) {
      elementsRef.current = scene;
      previousRef.current = new Map(scene.map((item) => [item.id, JSON.stringify(item)]));
      return;
    }
    const isLocalBoard = Boolean(localSelected);
    const nextCanvasState = {
      ...(typeof appState.viewBackgroundColor === 'string' ? { viewBackgroundColor: appState.viewBackgroundColor } : {}),
      ...(typeof appState.gridSize === 'number' || appState.gridSize === null ? { gridSize: appState.gridSize } : {})
    };
    const canvasChanged = JSON.stringify(nextCanvasState) !== JSON.stringify(canvasStateRef.current);
    if (!isLocalBoard && canvasChanged && selected && canEdit) {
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
    const changed = scene.filter((element) => JSON.stringify(element) !== previous.get(element.id));
    elementsRef.current = scene;
    previousRef.current = new Map(scene.map((item) => [item.id, JSON.stringify(item)]));
    setElements(scene);
    if (isLocalBoard && localSelected) {
      const appSnapshot = {
        viewBackgroundColor: typeof appState.viewBackgroundColor === 'string' ? appState.viewBackgroundColor : '#ffffff',
        gridSize: typeof appState.gridSize === 'number' || appState.gridSize === null ? appState.gridSize : null
      };
      canvasStateRef.current = appSnapshot;
      const files = changedFiles || apiRef.current?.getFiles() || {};
      persistLocal({ ...localSelected, elements: scene, appState: appSnapshot, files });
      return;
    }
    if (selected && canEdit && (changed.length || canvasChanged)) {
      const draft: LocalCloudDraft = {
        id: selected.id, cloudId: selected.id, title: selected.title, created_at: selected.created_at,
        updated_at: new Date().toISOString(), elements: scene,
        appState: nextCanvasState, files: changedFiles || apiRef.current?.getFiles() || {}
      };
      setCloudDraft(draft); void smartBoardLocal.saveCloudDraft(draft).catch(() => setError('Could not save a local offline draft.'));
      if (changed.length) persist(selected.id, changed);
      else setSaveState('unsaved');
    }
  }, [selected, canEdit, persist, localSelected, persistLocal]);
  sceneChangeHandlerRef.current = onSceneChange;

  const closeBoard = () => {
    openBoardGenerationRef.current++;
    const pendingLocal = pendingLocalSceneRef.current;
    if (pendingLocal) { void smartBoardLocal.save(pendingLocal); pendingLocalSceneRef.current = null; }
    const closingBoardId = activeCloudBoardIdRef.current;
    if (closingBoardId) void flushCloudSave(closingBoardId);
    activeCloudBoardIdRef.current = null;
    channelRef.current?.close(); channelRef.current = null;
    window.clearTimeout(saveTimerRef.current);
    setSelected(null); setLocalSelected(null); setCloudDraft(null); setElements(null); setPresence([]); setCursors({}); setNetwork('disconnected'); setShareUrl(''); setError('');
    const url = new URL(window.location.href); url.searchParams.delete('meetBoard'); url.searchParams.delete('meetShare'); url.searchParams.delete('smartBoard');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    if (showCloudBoards) void refreshBoards();
  };

  const collaborateLocalBoard = (id = localSelected?.id || '') => {
    if (!id) return;
    setError('');
    if (!isSignedIn) {
      sessionStorage.setItem('nexora_smart_board_pending_collaboration', JSON.stringify({ id, createdAt: Date.now() }));
      setPendingCollaborationId(id);
      onSignIn();
      return;
    }
    setPendingCollaborationId(id);
  };

  const beginInsert = (kind: 'equation' | 'code' | 'table') => {
    setDialogValue(kind === 'equation' ? 'E = mc^2' : kind === 'code' ? 'function hello() {\n  return "NEXORA";\n}' : '');
    setTableSize({ rows: '3', columns: '3' });
    setInsertDialog({ kind });
  };

  const insertBoardObject = (kind: 'equation' | 'code' | 'table', value = dialogValue) => {
    const api = apiRef.current;
    if (!api) return;
    const appState = api.getAppState() as any;
    const zoom = Number(appState.zoom?.value) || 1;
    const x = -Number(appState.scrollX || 0) + window.innerWidth / (2 * zoom);
    const y = -Number(appState.scrollY || 0) + window.innerHeight / (2 * zoom);
    let skeletons: any[] = [];
    if (kind === 'equation') {
      if (!value.trim()) return;
      skeletons = [{ type: 'text', x, y, text: readableEquation(value), fontSize: 26, fontFamily: 1, strokeColor: '#0f172a' }];
    } else if (kind === 'code') {
      if (!value.trim()) return;
      skeletons = [{ type: 'text', x, y, text: value, fontSize: 18, fontFamily: 3, strokeColor: '#0f172a' }];
    } else {
      const rows = Math.max(1, Math.min(12, Number(tableSize.rows) || 3));
      const columns = Math.max(1, Math.min(10, Number(tableSize.columns) || 3));
      const cellWidth = 150; const cellHeight = 54;
      for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
        const cellX = x + column * cellWidth; const cellY = y + row * cellHeight;
        skeletons.push({ type: 'rectangle', x: cellX, y: cellY, width: cellWidth, height: cellHeight, strokeColor: '#334155', backgroundColor: row === 0 ? '#cffafe' : '#ffffff', fillStyle: 'solid', roughness: 0, strokeWidth: 1 });
        skeletons.push({ type: 'text', x: cellX + 10, y: cellY + 14, text: row === 0 ? `Header ${column + 1}` : '', fontSize: 16, fontFamily: 1, strokeColor: '#0f172a' });
      }
    }
    const created = convertToExcalidrawElements(skeletons as any);
    api.updateScene({ elements: [...api.getSceneElements(), ...created] });
    setInsertDialog(null);
  };

  const rename = async (board: WhiteboardRecord, title = dialogValue) => {
    if (!title?.trim()) return;
    try { await whiteboardService.renameBoard(board.id, title); setBoards((current) => current.map((item) => item.id === board.id ? { ...item, title: title.trim().slice(0, 120) } : item)); if (selected?.id === board.id) setSelected({ ...board, title: title.trim().slice(0, 120) }); setInsertDialog(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not rename this board.'); }
  };

  const removeBoard = async (board: WhiteboardRecord) => {
    if (!window.confirm(`Delete “${board.title}” and its saved drawing? This cannot be undone.`)) return;
    try { await whiteboardService.deleteBoard(board.id); setBoards((current) => current.filter((item) => item.id !== board.id)); if (selected?.id === board.id) closeBoard(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete this board.'); }
  };

  const duplicate = async (board: WhiteboardRecord) => {
    setBusy(true);
    try { const copy = await whiteboardService.duplicateBoard(board); await refreshBoards(); await openBoard(copy); }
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
      pendingCloudSaveRef.current.delete(selected.id);
      window.clearTimeout(saveTimerRef.current);
      setSaveState('saved'); setSavedAt(new Date().toISOString());
    } catch (cause) { setSaveState('error'); setError(cause instanceof Error ? cause.message : 'Cloud save failed.'); }
  };

  const exportScene = async (kind: 'png' | 'svg' | 'json' | 'pdf-landscape' | 'pdf-portrait') => {
    const api = apiRef.current;
    const activeTitle = localSelected?.title || selected?.title;
    if (!api || !activeTitle) return;
    const sceneElements = api.getSceneElements();
    const appState = api.getAppState();
    const files = api.getFiles();
    const base = activeTitle.trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'NEXORA-board';
    try {
      const isPdf = kind === 'pdf-landscape' || kind === 'pdf-portrait';
      const pdfWindow = isPdf ? window.open('', '_blank') : null;
      if (isPdf && !pdfWindow) throw new Error('Allow pop-ups to print or save as PDF.');
      if (kind === 'png') {
        const blob = await exportToBlob({ elements: sceneElements, appState, files, mimeType: 'image/png', exportPadding: 24 }); download(blob, `${base}.png`);
      } else if (kind === 'svg') {
        const svg = await exportToSvg({ elements: sceneElements, appState, files, exportPadding: 24 });
        download(new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
      } else if (kind === 'json') {
        const json = serializeAsJSON(sceneElements, appState, files, 'local');
        download(new Blob([json], { type: 'application/json' }), `${base}.excalidraw`);
      } else if (isPdf) {
        const svg = await exportToSvg({ elements: sceneElements, appState, files, exportPadding: 24 });
        const orientation = kind === 'pdf-landscape' ? 'landscape' : 'portrait';
        pdfWindow!.document.write(`<!doctype html><html><head><title>${base}</title><style>@page{size:A4 ${orientation};margin:12mm}html,body{margin:0;background:#fff}svg{display:block;width:100%;height:auto;overflow:visible}body{color:#000}</style></head><body>${svg.outerHTML}<script>window.onload=()=>setTimeout(()=>window.print(),250)</script></body></html>`);
        pdfWindow!.document.close();
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : `Could not export ${kind.toUpperCase()}.`); }
  };

  const filtered = useMemo(() => boards.filter((board) => board.title.toLowerCase().includes(query.trim().toLowerCase())), [boards, query]);
  const localFiltered = useMemo(() => localBoards.filter((board) => board.title.toLowerCase().includes(query.trim().toLowerCase())), [localBoards, query]);
  const owned = filtered.filter((board) => board.owner_id === profile.id);
  const shared = filtered.filter((board) => board.owner_id !== profile.id);
  const recentIds = useMemo(() => {
    try { return JSON.parse(localStorage.getItem(`nexora_meet_recent_${profile.id}`) || '[]') as string[]; } catch { return []; }
  }, [boards, profile.id]);
  const recent = filtered.filter((board) => recentIds.includes(board.id));
  const saveLabel = saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? (savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'All changes saved') : saveState === 'error' ? 'Save failed' : 'Unsaved changes';

  const actionDialog = insertDialog && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setInsertDialog(null); }}><form role="dialog" aria-modal="true" aria-labelledby="board-dialog-title" className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-2xl" onSubmit={(event) => { event.preventDefault(); if (insertDialog.kind === 'rename') { if (localSelected) void renameLocalBoard(localSelected); else if (selected) void rename(selected); } else insertBoardObject(insertDialog.kind); }}><div className="flex items-center justify-between"><h2 id="board-dialog-title" className="text-base font-bold text-white">{insertDialog.kind === 'rename' ? 'Rename board' : insertDialog.kind === 'equation' ? 'Insert equation' : insertDialog.kind === 'code' ? 'Insert code' : 'Insert table'}</h2><button type="button" aria-label="Close" onClick={() => setInsertDialog(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"><X size={16} /></button></div>{insertDialog.kind === 'table' ? <div className="mt-4 grid grid-cols-2 gap-3"><label className="text-xs text-slate-300">Rows (1–12)<input type="number" min="1" max="12" value={tableSize.rows} onChange={(event) => setTableSize((size) => ({ ...size, rows: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white" /></label><label className="text-xs text-slate-300">Columns (1–10)<input type="number" min="1" max="10" value={tableSize.columns} onChange={(event) => setTableSize((size) => ({ ...size, columns: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white" /></label></div> : <label className="mt-4 block text-xs text-slate-300">{insertDialog.kind === 'rename' ? 'Board title' : insertDialog.kind === 'equation' ? 'Equation (common LaTeX commands supported)' : 'Code snippet'}<textarea autoFocus rows={insertDialog.kind === 'code' ? 7 : 2} maxLength={insertDialog.kind === 'rename' ? 120 : 4000} value={dialogValue} onChange={(event) => setDialogValue(event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500" /></label>}<div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setInsertDialog(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300">Cancel</button><button type="submit" className="rounded-lg bg-cyan-300 px-4 py-2 text-xs font-bold text-slate-950">{insertDialog.kind === 'rename' ? 'Save name' : 'Insert'}</button></div></form></div>;

  if (localSelected && elements) return <section className="flex min-h-[calc(100dvh-11rem)] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
    {actionDialog}
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-3 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3"><button title="Back to boards" aria-label="Back to boards" onClick={closeBoard} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"><ArrowLeft size={18} /></button><div className="min-w-0"><h1 className="max-w-[45vw] truncate text-sm font-bold text-white sm:text-base">{localSelected.title}</h1><div className="mt-1 text-[11px] text-emerald-300">Saved on this device · works offline</div></div></div>
      <div className="flex flex-wrap items-center gap-1.5"><button onClick={() => beginInsert('equation')} className="rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800">ƒx Equation</button><button onClick={() => beginInsert('code')} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800"><Code2 size={13} />Code</button><button onClick={() => beginInsert('table')} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800"><Table2 size={13} />Table</button><button onClick={() => { setDialogValue(localSelected.title); setInsertDialog({ kind: 'rename', title: localSelected.title }); }} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">Rename</button><button onClick={() => void duplicateLocalBoard(localSelected)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">Duplicate</button><button onClick={() => collaborateLocalBoard()} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-300 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-200"><Share2 size={14} />Collaborate / Invite Others</button><ExportMenu onExport={exportScene} /></div>
    </header>
    {error && <div role="alert" className="mx-3 mt-3 flex items-start justify-between gap-2 rounded-xl border border-amber-700/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
    <div className="min-h-[560px] flex-1 bg-white [&_.excalidraw]:h-full [&_.excalidraw]:min-h-[560px] [&_.excalidraw__canvas]:touch-none"><StableExcalidraw key={localSelected.id} theme={theme} UIOptions={LOCAL_EXCALIDRAW_UI_OPTIONS} initialData={localInitialData} excalidrawAPI={bindExcalidrawApi} onChange={stableSceneChange} /></div>
    <footer className="flex justify-between border-t border-slate-800 px-4 py-2 text-[10px] text-slate-500"><span>Your work is stored in this browser. Collaboration is optional.</span><span>{saveLabel}</span></footer>
  </section>;

  if (selected && elements) return <section className={`${classroomBoardId ? 'h-full min-h-0' : 'min-h-[calc(100dvh-11rem)]'} flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl`}>
    {actionDialog}
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-3 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        {!classroomBoardId && <button title="Back to board library" aria-label="Back to board library" onClick={closeBoard} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"><ArrowLeft size={18} /></button>}
        <div className="min-w-0"><div className="flex items-center gap-2"><h1 className="max-w-[45vw] truncate text-sm font-bold text-white sm:text-base">{selected.title}</h1>{!canEdit && <span className="flex items-center gap-1 rounded-full bg-slate-800 px-2 py-1 text-[10px] text-slate-300"><LockKeyhole size={11} /> Viewer</span>}</div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400"><span className={`h-1.5 w-1.5 rounded-full ${network === 'connected' ? 'bg-emerald-400' : network === 'error' ? 'bg-rose-400' : 'bg-amber-400'}`} />{network === 'connected' ? 'Live sync · ~1.5s' : network === 'reconnecting' ? 'Reconnecting…' : network === 'error' ? 'Live sync unavailable · edits save locally until reconnected' : 'Connecting…'}<span className="text-slate-600">·</span><span>{saveLabel}</span>{network === 'error' && <button onClick={() => void openBoard(selected, classroomShareToken || undefined, classroomCanEdit)} className="rounded border border-rose-700/60 px-2 py-0.5 text-rose-200">Reconnect</button>}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="hidden items-center -space-x-2 sm:flex" aria-label={`${presence.length} participants online`}>{presence.slice(0, 4).map((user) => <div key={user.userId} title={`${user.displayName}${user.canEdit ? '' : ' (viewer)'}`} className="grid h-7 w-7 place-items-center overflow-hidden rounded-full border-2 border-slate-900 bg-cyan-900 text-[10px] font-bold text-cyan-100">{user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : user.displayName.slice(0, 1).toUpperCase()}</div>)}<span className="ml-3 flex items-center gap-1 text-[10px] text-slate-400"><Users size={12} />{presence.length}</span></div>
        {boardOwner && <><select aria-label="Link permission" value={shareMode} onChange={(event) => setShareMode(event.target.value as 'view' | 'edit')} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-[11px] text-slate-300"><option value="edit">Link: can edit</option><option value="view">Link: view only</option></select><button onClick={() => void makeShareLink()} title="Create and copy a sign-in protected share link" className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300"><Share2 size={14} />Share</button>{selected.share_enabled && <button onClick={() => void disableSharing()} title="Revoke this link and link-granted access" className="rounded-lg border border-rose-900/70 px-2.5 py-2 text-[11px] text-rose-300 hover:bg-rose-950/40">Revoke</button>}</>}
        {saveState === 'error' && <button onClick={() => void retrySave()} className="rounded-lg border border-amber-700/60 px-2.5 py-2 text-[11px] text-amber-200 hover:bg-amber-950/40">Retry save</button>}
        {canEdit && <><button onClick={() => beginInsert('equation')} className="rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800">ƒx Equation</button><button onClick={() => beginInsert('code')} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800"><Code2 size={13} />Code</button><button onClick={() => beginInsert('table')} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800"><Table2 size={13} />Table</button></>}
        <ExportMenu onExport={exportScene} />
      </div>
    </header>
    {error && <div role="alert" className="mx-3 mt-3 flex items-start justify-between gap-2 rounded-xl border border-amber-700/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
    {shareUrl && <div className="mx-3 mt-3 flex items-center gap-2 rounded-xl border border-cyan-900/50 bg-cyan-950/30 px-3 py-2 text-xs text-cyan-100"><Check size={14} /><span className="min-w-0 flex-1 truncate">Sign-in protected link copied: {shareUrl}</span><button onClick={() => void navigator.clipboard.writeText(shareUrl)} aria-label="Copy share link" className="rounded p-1 hover:bg-slate-800"><Clipboard size={14} /></button></div>}
    {classroomBoardId && <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-slate-700 bg-slate-900/95 px-3 py-2 shadow backdrop-blur" aria-label="Smart Board drawing tools">
      <span className="mr-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Board tools</span>
      <button disabled={!canEdit} onClick={() => setBoardTool('freedraw')} title="Pen" aria-label="Pen" className="inline-flex items-center gap-1 rounded-lg border border-cyan-700 bg-cyan-950/60 px-3 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"><Pencil size={14}/>Pen</button>
      <button disabled={!canEdit} onClick={() => setBoardTool('eraser')} title="Eraser" aria-label="Eraser" className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:opacity-40"><Eraser size={14}/>Erase</button>
      <button disabled={!canEdit} onClick={() => setBoardTool('selection')} title="Select and move" aria-label="Select and move" className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:opacity-40"><MousePointer2 size={14}/>Select</button>
      <span className="mx-1 h-6 border-l border-slate-700" />
      <span className="text-[10px] text-slate-400">Color</span>
      {BOARD_COLORS.map((color) => <button key={color} disabled={!canEdit} onClick={() => setBoardStroke(color)} title={`Pen color ${color}`} aria-label={`Pen color ${color}`} aria-pressed={boardColor === color} className={`h-7 w-7 rounded-full border-2 disabled:opacity-40 ${boardColor === color ? 'border-white ring-2 ring-cyan-400' : 'border-slate-600'}`} style={{ backgroundColor: color }} />)}
      <span className="mx-1 h-6 border-l border-slate-700" />
      <span className="text-[10px] text-slate-400">Pen size</span>
      {[2, 4, 8].map((width) => <button key={width} disabled={!canEdit} onClick={() => setBoardStroke(boardColor, width)} aria-label={`Pen size ${width}`} aria-pressed={boardWidth === width} className={`rounded-lg border px-2.5 py-1.5 text-xs disabled:opacity-40 ${boardWidth === width ? 'border-cyan-500 bg-cyan-950 text-cyan-100' : 'border-slate-700 text-slate-300'}`}>{width}px</button>)}
    </div>}
    <div className={`relative flex-1 bg-white [&_.excalidraw]:h-full [&_.excalidraw__canvas]:touch-none ${classroomBoardId ? 'min-h-0 [&_.excalidraw]:min-h-0' : 'min-h-[560px] [&_.excalidraw]:min-h-[560px]'}`} onPointerMove={(event) => {
      if (!channelRef.current) return;
      const box = event.currentTarget.getBoundingClientRect();
      cursorQueuedRef.current = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
      if (!cursorTimerRef.current) cursorTimerRef.current = window.setTimeout(() => {
        const point = cursorQueuedRef.current; cursorTimerRef.current = undefined;
        if (point) void channelRef.current?.sendCursor(point.x, point.y);
      }, 120);
    }}>
      <StableExcalidraw key={selected.id} theme={theme} viewModeEnabled={!canEdit} UIOptions={CLOUD_EXCALIDRAW_UI_OPTIONS} initialData={cloudInitialData} excalidrawAPI={bindExcalidrawApi} onChange={stableSceneChange} />
      {Object.values(cursors).filter((cursor) => cursor.cursor).map((cursor) => <span key={cursor.userId} className="pointer-events-none absolute z-10 rounded bg-cyan-800/90 px-2 py-1 text-[10px] text-white shadow" style={{ left: `${(cursor.cursor?.x || 0) * 100}%`, top: `${(cursor.cursor?.y || 0) * 100}%` }}>{cursor.displayName}</span>)}
    </div>
    {!classroomBoardId && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-4 py-2 text-[10px] text-slate-500"><span>{canEdit ? 'Editable scene · changes autosave to your NEXORA account' : 'View only · ask the board owner for edit access'} · Images disabled until storage quota and access are reviewed</span><span>Equations, code snippets, and editable table shapes can be inserted from the toolbar.</span></footer>}
  </section>;

  if (classroomBoardId) return <section className="grid min-h-[45vh] place-items-center rounded-xl border border-slate-800 bg-slate-950 p-6 text-center">
    <div><div className="text-sm font-semibold text-cyan-100">{!isSignedIn ? 'Sign in to open the classroom Smart Board' : error ? 'The classroom Smart Board could not connect' : 'Opening the shared classroom Smart Board…'}</div>
      {error && <p role="alert" className="mx-auto mt-2 max-w-xl text-xs leading-5 text-amber-200">{error}</p>}
      {!isSignedIn ? <button onClick={onSignIn} className="mt-4 rounded-lg bg-cyan-300 px-4 py-2 text-xs font-bold text-slate-950">Continue with your NEXORA account</button>
        : error && <button onClick={() => { setError(''); void whiteboardService.getBoard(classroomBoardId).then((board) => openBoard(board, undefined, classroomCanEdit)).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not reconnect to the classroom Smart Board.')); }} className="mt-4 rounded-lg border border-cyan-800 px-4 py-2 text-xs font-semibold text-cyan-100">Retry shared board</button>}
    </div>
  </section>;

  return <section className="space-y-6">
    {actionDialog}
    <div className="relative overflow-hidden rounded-3xl border border-cyan-900/40 bg-gradient-to-br from-slate-900 via-slate-950 to-cyan-950/60 px-6 py-7 shadow-xl sm:px-9 sm:py-9">
      <div className="absolute -right-10 -top-16 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
    <div className="relative flex flex-wrap items-end justify-between gap-5"><div><div className="flex items-center gap-2 text-cyan-300"><Pencil size={15} /><span className="text-xs font-bold uppercase tracking-[0.24em]">NEXORA SMART BOARD</span></div><h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">A classroom board, ready when you are.</h1>{!classroomBoardId && <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">Open Smart Board as Guest for a fully local board without Google sign-in. Guest boards stay in this browser; sign-in is only needed to collaborate.</p>}</div>{!classroomBoardId && <button disabled={busy} onClick={() => void createLocalBoard()} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-cyan-950/30 hover:bg-cyan-200 disabled:opacity-60"><Plus size={17} />Open Smart Board as Guest</button>}</div>
      <div className="relative mt-6 flex flex-wrap gap-2 text-[11px] text-slate-300"><span className="rounded-full border border-slate-700 bg-slate-950/50 px-3 py-1.5">No account needed</span><span className="rounded-full border border-slate-700 bg-slate-950/50 px-3 py-1.5">Local autosave · offline ready</span><span className="rounded-full border border-slate-700 bg-slate-950/50 px-3 py-1.5">Excalidraw tools and export</span></div>
    </div>
    {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-amber-700/50 bg-amber-950/40 px-4 py-3 text-xs leading-5 text-amber-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="text-lg font-bold text-white">On this device</h2><p className="mt-1 text-xs text-slate-400">Local boards never write to Supabase.</p></div><div className="flex gap-2"><label className="flex w-full items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2.5 sm:w-64"><Search size={15} className="text-slate-500" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search boards" className="w-full bg-transparent text-xs text-white outline-none placeholder:text-slate-500" /></label><button onClick={openCloudBoards} className="whitespace-nowrap rounded-xl border border-cyan-800 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-950/40">{isSignedIn ? 'My cloud boards' : 'Collaborate / Invite Others'}</button></div></div>
    {!localFiltered.length ? <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-9 text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-800 text-cyan-300"><Pencil size={22} /></div><h3 className="mt-4 font-bold text-white">No local boards yet</h3><p className="mt-2 text-xs text-slate-400">Open Smart Board to start drawing. Your work saves in this browser.</p><button onClick={() => void createLocalBoard()} className="mt-5 rounded-lg bg-cyan-300 px-4 py-2.5 text-xs font-bold text-slate-950">Open Smart Board</button></div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{localFiltered.map((board) => <article key={board.id} className="group rounded-2xl border border-slate-800 bg-slate-900/75 p-4"><button onClick={() => void openLocalBoard(board.id)} className="block w-full text-left"><div className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-cyan-400/10 text-cyan-300"><Pencil size={19} /></div><h3 className="truncate text-sm font-bold text-white">{board.title}</h3><p className="mt-1 text-[11px] text-slate-500">Saved locally · {new Date(board.updated_at).toLocaleDateString()}</p></button><div className="mt-4 flex gap-1 border-t border-slate-800 pt-3"><button onClick={() => void openLocalBoard(board.id)} className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700">Open board</button><button title="Duplicate" onClick={() => void duplicateLocalBoard(board)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><Copy size={14} /></button><button title="Rename" onClick={() => { setDialogValue(board.title); setInsertDialog({ kind: 'rename', title: board.title }); setLocalSelected(board); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><Pencil size={14} /></button><button title="Delete" onClick={() => void deleteLocalBoard(board)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-950/60 hover:text-rose-300"><Trash2 size={14} /></button></div></article>)}</div>}
    {showCloudBoards && isSignedIn && <><div className="flex items-center justify-between border-t border-slate-800 pt-5"><div><h2 className="text-lg font-bold text-white">Collaborative boards</h2><p className="mt-1 text-xs text-slate-400">Private cloud boards available on your signed-in account.</p></div><button onClick={() => setShowCloudBoards(false)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">Hide</button></div>{busy && !boards.length ? <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-400"><Loader2 className="animate-spin" size={16} />Loading cloud boards…</div> : <><BoardSection title="Owned and shared with me" boards={owned} profileId={profile.id} onOpen={(board) => void openBoard(board)} onRename={(board) => { setDialogValue(board.title); setInsertDialog({ kind: 'rename', title: board.title }); setSelected(board); }} onDelete={(board) => void removeBoard(board)} onDuplicate={(board) => void duplicate(board)} /><BoardSection title="Shared with me" boards={shared} profileId={profile.id} onOpen={(board) => void openBoard(board)} onRename={(board) => { setDialogValue(board.title); setInsertDialog({ kind: 'rename', title: board.title }); setSelected(board); }} onDelete={(board) => void removeBoard(board)} onDuplicate={(board) => void duplicate(board)} />{!filtered.length && <p className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-center text-xs text-slate-400">No cloud boards yet. Open a local board and choose Collaborate / Invite Others to sync it.</p>}</>}</>}
  </section>;
};

function ExportMenu({ onExport }: { onExport: (kind: 'png' | 'svg' | 'json' | 'pdf-landscape' | 'pdf-portrait') => void }) {
  const [open, setOpen] = useState(false);
  return <div className="relative"><button onClick={() => setOpen((value) => !value)} aria-expanded={open} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"><Download size={14} />Export</button>{open && <div className="absolute right-0 top-full z-20 mt-2 grid min-w-44 overflow-hidden rounded-xl border border-slate-700 bg-slate-950 p-1 shadow-2xl">{([['png','PNG image'],['svg','SVG vector'],['json','Editable scene'],['pdf-landscape','PDF · Landscape'],['pdf-portrait','PDF · Portrait']] as const).map(([kind,label]) => <button key={kind} onClick={() => { setOpen(false); onExport(kind); }} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-slate-200 hover:bg-slate-800">{kind === 'png' ? <Image size={14} /> : kind.startsWith('pdf') ? <Printer size={14} /> : kind === 'svg' ? <FileText size={14} /> : <FileJson2 size={14} />}{label}</button>)}</div>}</div>;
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
