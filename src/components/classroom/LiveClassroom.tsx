import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, CameraOff, Clock, Code2, Copy, Download, HardDrive, Hand, Loader2, Maximize2, MessageCircle, Mic, MicOff, MonitorUp, MoreHorizontal, Pause, Pencil, Play, Plus, Presentation, Send, Square, Timer, Trash2, Users, Video, X } from 'lucide-react';
import { LocalParticipant, Participant, Room, RoomEvent, Track, VideoQuality } from 'livekit-client';
import type { UserProfile } from '../../types';
import { canEditPresentedBoard, classroomService, DEFAULT_CLASSROOM_CODE, type ClassroomBoardPermissionMode, type ClassroomCodeState, type ClassroomDetails, type ClassroomMember, type ClassroomMessage, type ClassroomRecord, type ScreenAnnotation } from '../../services/classroom';
import { whiteboardService, type WhiteboardRecord } from '../../services/whiteboards';
import { containedMediaRect, normalizedMediaPoint, shouldApplyAnnotationSnapshot } from '../../services/screenAnnotationGeometry';
import { ClassroomRecordingEngine, deleteClassroomRecording, listClassroomRecordings, markInterruptedClassroomRecordings, readRecordingBlob, renameClassroomRecording, saveRecordingToDevice, type ClassroomRecording } from '../../services/classroomRecording';
import { useLiveClockNow } from '../../services/useLiveClockNow';

const EmbeddedMeetWorkspace = lazy(() => import('../meet/MeetWorkspace').then((module) => ({ default: module.MeetWorkspace })));
const ClassroomCodePresentation = lazy(() => import('../coding/CodingLab').then((module) => ({ default: module.CodingLab })));
type Props = { profile: UserProfile; theme: 'dark' | 'light'; onSignIn: () => void; timeZone?: string; is24Hour?: boolean };
type ActiveRoom = { classroom: ClassroomRecord; membership: ClassroomMember };

function apiMessage(error: unknown) { return error instanceof Error ? error.message : 'Classroom request failed.'; }
function canManageClassroomMember(member: ClassroomMember | null | undefined) { return member?.role === 'host' || member?.role === 'teacher'; }
export function formatClassDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* Retry via the browser's copy command for embedded/permission-restricted contexts. */ }
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  field.style.pointerEvents = 'none';
  document.body.appendChild(field);
  field.focus();
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Clipboard access was blocked by this browser.');
}

function VideoTile({ participant, local, active, compact = false, source = 'primary', room, canAnnotate = false, annotations = [], onAnnotationsChange }: { participant: Participant; local?: boolean; active?: boolean; compact?: boolean; source?: 'primary' | 'camera' | 'screen'; room?: Room | null; canAnnotate?: boolean; annotations?: ScreenAnnotation[]; onAnnotationsChange?: (annotations: ScreenAnnotation[]) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<ScreenAnnotation | null>(null);
  const redoRef = useRef<ScreenAnnotation[]>([]);
  const [annotationTool, setAnnotationTool] = useState<ScreenAnnotation['tool']>('pen');
  const [draft, setDraft] = useState<ScreenAnnotation | null>(null);
  const screen = participant.getTrackPublication(Track.Source.ScreenShare)?.track;
  const camera = participant.getTrackPublication(Track.Source.Camera)?.track;
  const audio = participant.getTrackPublication(Track.Source.Microphone)?.track;
  const video = source === 'screen' ? screen : source === 'camera' ? camera : screen || camera;
  useEffect(() => {
    if (!video || !videoRef.current) return;
    video.attach(videoRef.current);
    return () => { video.detach(videoRef.current!); };
  }, [video]);
  useEffect(() => {
    if (!audio || !audioRef.current || local) return;
    audio.attach(audioRef.current);
    return () => { audio.detach(audioRef.current!); };
  }, [audio, local]);
  const pointAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const bounds = stageRef.current?.getBoundingClientRect();
    const videoElement = videoRef.current;
    if (!bounds) return null;
    return normalizedMediaPoint(event.clientX, event.clientY, bounds,
      videoElement?.videoWidth || bounds.width, videoElement?.videoHeight || bounds.height);
  };
  useEffect(() => {
    if (source !== 'screen' || !canvasRef.current || !stageRef.current) return;
    const canvas = canvasRef.current; const stage = stageRef.current;
    const paint = () => {
      const bounds = stage.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(bounds.width * dpr)); canvas.height = Math.max(1, Math.round(bounds.height * dpr));
      canvas.style.width = `${bounds.width}px`; canvas.style.height = `${bounds.height}px`;
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, bounds.width, bounds.height);
      const videoElement = videoRef.current; const vw = videoElement?.videoWidth || bounds.width; const vh = videoElement?.videoHeight || bounds.height;
      const media = containedMediaRect(bounds.width, bounds.height, vw, vh); const w = media.width; const h = media.height;
      const left = media.left; const top = media.top;
      const all = [...annotations, ...(draft ? [draft] : [])];
      for (const annotation of all) {
        if (!annotation.points.length) continue;
        const points = annotation.points.map((point) => ({ x: left + point.x * w, y: top + point.y * h }));
        ctx.save(); ctx.globalCompositeOperation = annotation.tool === 'eraser' ? 'destination-out' : 'source-over';
        ctx.globalAlpha = annotation.tool === 'highlighter' ? 0.26 : annotation.tool === 'laser' ? 0.9 : 1;
        ctx.strokeStyle = annotation.tool === 'laser' ? '#fb3b52' : annotation.color; ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = annotation.tool === 'highlighter' ? Math.max(10, w * 0.015) : annotation.tool === 'eraser' ? Math.max(18, w * 0.025) : Math.max(2, w * 0.0028);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (annotation.tool === 'text' && annotation.text) {
          ctx.globalAlpha = 1; ctx.font = `600 ${Math.max(16, w * 0.026)}px sans-serif`; ctx.fillText(annotation.text, points[0].x, points[0].y);
        } else if (annotation.tool === 'rectangle' && points.length >= 2) {
          const first = points[0]; const last = points[points.length - 1]; ctx.strokeRect(first.x, first.y, last.x - first.x, last.y - first.y);
        } else if (annotation.tool === 'arrow' && points.length >= 2) {
          const start = points[0]; const end = points[points.length - 1]; const angle = Math.atan2(end.y - start.y, end.x - start.x); const head = Math.max(10, w * 0.016);
          ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6)); ctx.moveTo(end.x, end.y); ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6)); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y); for (const point of points.slice(1)) ctx.lineTo(point.x, point.y); ctx.stroke();
          if (annotation.tool === 'laser') { const tip = points[points.length - 1]; ctx.beginPath(); ctx.arc(tip.x, tip.y, Math.max(4, w * 0.006), 0, Math.PI * 2); ctx.fill(); }
        }
        ctx.restore();
      }
    };
    const observer = new ResizeObserver(paint); observer.observe(stage); paint();
    videoRef.current?.addEventListener('loadedmetadata', paint);
    return () => { observer.disconnect(); videoRef.current?.removeEventListener('loadedmetadata', paint); };
  }, [source, annotations, draft, video]);
  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canAnnotate || !onAnnotationsChange) return;
    const point = pointAt(event); if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const text = annotationTool === 'text' ? window.prompt('Annotation text (up to 500 characters)')?.slice(0, 500) : undefined;
    if (annotationTool === 'text' && !text?.trim()) return;
    const stroke: ScreenAnnotation = { id: crypto.randomUUID(), tool: annotationTool, color: annotationTool === 'highlighter' ? '#ffd84d' : '#ff4f67', points: [point], ...(text ? { text: text.trim() } : {}) };
    drawingRef.current = stroke; setDraft(stroke);
  };
  const continueDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const point = pointAt(event); if (!point) return;
    const updated = { ...drawingRef.current, points: [...drawingRef.current.points.slice(-598), point] };
    drawingRef.current = updated; setDraft(updated);
  };
  const finishDrawing = () => {
    const stroke = drawingRef.current; drawingRef.current = null; setDraft(null);
    if (!stroke || !onAnnotationsChange) return;
    redoRef.current = [];
    onAnnotationsChange([...annotations, stroke].slice(-500));
  };
  const undoAnnotation = () => {
    if (!annotations.length) return;
    redoRef.current.push(annotations[annotations.length - 1]); onAnnotationsChange?.(annotations.slice(0, -1));
  };
  const redoAnnotation = () => {
    const stroke = redoRef.current.pop(); if (stroke) onAnnotationsChange?.([...annotations, stroke]);
  };
  const name = participant.name || participant.identity || 'Participant';
  return <div ref={stageRef} className={`relative overflow-hidden rounded-2xl border bg-slate-950 ${active ? 'border-cyan-300 ring-2 ring-cyan-400/50' : 'border-slate-700'} ${compact ? 'aspect-video' : 'min-h-40 aspect-video'}`}>
    <video ref={videoRef} autoPlay playsInline muted={Boolean(local)} className={`h-full w-full ${source === 'screen' ? 'object-contain' : 'object-cover'} ${video ? '' : 'hidden'}`} />
    {source === 'screen' && <><canvas ref={canvasRef} className={`absolute inset-0 z-10 h-full w-full ${canAnnotate ? 'cursor-crosshair touch-none' : 'pointer-events-none'}`} onPointerDown={startDrawing} onPointerMove={continueDrawing} onPointerUp={finishDrawing} onPointerCancel={finishDrawing} />{canAnnotate && <div className="absolute left-2 top-2 z-20 flex flex-wrap gap-1 rounded-xl border border-slate-600 bg-slate-950/90 p-1 shadow-xl">{(['pen', 'highlighter', 'eraser', 'arrow', 'rectangle', 'text', 'laser'] as const).map((tool) => <button key={tool} onClick={() => setAnnotationTool(tool)} aria-pressed={annotationTool === tool} className={`rounded-lg px-2 py-1.5 text-[10px] font-semibold capitalize ${annotationTool === tool ? 'bg-cyan-300 text-slate-950' : 'text-slate-200 hover:bg-slate-800'}`}>{tool}</button>)}<button onClick={undoAnnotation} title="Undo last annotation" className="rounded-lg px-2 py-1.5 text-[10px] text-slate-200 hover:bg-slate-800">Undo</button><button onClick={redoAnnotation} title="Redo annotation" className="rounded-lg px-2 py-1.5 text-[10px] text-slate-200 hover:bg-slate-800">Redo</button><button onClick={() => { redoRef.current = annotations; onAnnotationsChange?.([]); }} title="Clear annotations" className="rounded-lg px-2 py-1.5 text-[10px] text-rose-200 hover:bg-rose-950/60">Clear</button></div>}</>}
    {!video && <div className="grid h-full min-h-40 place-items-center bg-gradient-to-br from-slate-800 to-slate-950"><div className="grid h-14 w-14 place-items-center rounded-full bg-slate-700 text-lg font-bold text-cyan-100">{name.slice(0, 1).toUpperCase()}</div></div>}
    {audio && !local && <audio ref={audioRef} autoPlay />}
    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 pb-3 pt-8 text-xs font-semibold text-white"><span className="truncate">{name}{local ? ' · You' : ''}{screen ? ' · Sharing screen' : ''}{active ? ' · Speaking' : ''}</span><span className="flex shrink-0 items-center gap-2"><span aria-label={participant.isCameraEnabled ? 'Camera on' : 'Camera off'} title={participant.isCameraEnabled ? 'Camera on' : 'Camera off'}>{participant.isCameraEnabled ? <Camera size={14}/> : <CameraOff size={14}/>}</span><span aria-label={participant.isMicrophoneEnabled ? 'Microphone on' : 'Microphone off'} title={participant.isMicrophoneEnabled ? 'Microphone on' : 'Microphone off'}>{participant.isMicrophoneEnabled ? <Mic size={14} /> : <MicOff size={14} />}</span></span></div>
  </div>;
}

export const LiveClassroom: React.FC<Props> = ({ profile, theme, onSignIn, timeZone, is24Hour = false }) => {
  const signedIn = profile.id !== 'guest' && Boolean(profile.email?.includes('@'));
  const [title, setTitle] = useState('NEXORA Live Classroom');
  const [recoveryCode] = useState(() => {
    const pathCode = window.location.pathname.match(/^\/classroom\/([A-HJ-NP-Z2-9]{8})$/i)?.[1];
    return (pathCode || new URLSearchParams(window.location.search).get('classroom') || sessionStorage.getItem('nexora_active_classroom') || '').toUpperCase();
  });
  const [code, setCode] = useState(recoveryCode);
  const recoveryAttempted = useRef(false);
  const [active, setActive] = useState<ActiveRoom | null>(null);
  const [details, setDetails] = useState<ClassroomDetails | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mediaMessage, setMediaMessage] = useState('');
  const [room, setRoom] = useState<Room | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'reconnecting' | 'disconnected'>('connecting');
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [handRaised, setHandRaised] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [codeWorkspaceVisited, setCodeWorkspaceVisited] = useState(false);
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [expandedStage, setExpandedStage] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsNotice, setToolsNotice] = useState('');
  const [participantPage, setParticipantPage] = useState(0);
  const [boards, setBoards] = useState<WhiteboardRecord[]>([]);
  const [showBoards, setShowBoards] = useState(false);
  const [rememberedBoard, setRememberedBoard] = useState<{ classroomId: string; boardId: string; shareToken?: string } | null>(null);
  const [presenterName, setPresenterName] = useState('');
  const [activeSpeakers, setActiveSpeakers] = useState<Set<string>>(new Set());
  const [annotations, setAnnotations] = useState<ScreenAnnotation[]>([]);
  const annotationVersionRef = useRef(0);
  const presentationVersionRef = useRef(-1);
  const annotationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const presentationRef = useRef<ClassroomDetails['presentation']>(null);
  const classroomLayoutManagersRef = useRef<Set<string>>(new Set());
  const codeVersionRef = useRef(0);
  const codeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const presentationRequestRef = useRef(Promise.resolve());
  const [codeConflict, setCodeConflict] = useState(false);
  const [recordOnStart, setRecordOnStart] = useState(false);
  const [includeTeacherMic, setIncludeTeacherMic] = useState(false);
  const [includeDisplayAudio, setIncludeDisplayAudio] = useState(false);
  const [recording, setRecording] = useState<ClassroomRecording | null>(null);
  const recordingEngineRef = useRef<ClassroomRecordingEngine | null>(null);
  const [recordingList, setRecordingList] = useState<ClassroomRecording[]>([]);
  const [recordingChoice, setRecordingChoice] = useState<ClassroomRecording | null>(null);
  const [recordingWorking, setRecordingWorking] = useState(false);
  const [recordingPreview, setRecordingPreview] = useState<{ id: string; url: string } | null>(null);
  const [remoteRecording, setRemoteRecording] = useState(false);
  useEffect(() => { if (details?.presentation?.mode === 'code') setCodeWorkspaceVisited(true); }, [details?.presentation?.mode]);

  const refreshRecordingList = useCallback(async () => {
    if (!signedIn) return;
    try { setRecordingList(await listClassroomRecordings(profile.id)); }
    catch (cause) { setError(`Local recording storage could not be opened. ${apiMessage(cause)}`); }
  }, [profile.id, signedIn]);

  useEffect(() => {
    let alive = true;
    if (signedIn) void markInterruptedClassroomRecordings(profile.id).then((rows) => { if (alive && rows.length) setError(`${rows.length} classroom recording${rows.length === 1 ? '' : 's'} recovered after an unexpected reload. Find them in the local recording library.`); }).catch((cause) => { if (alive) setError(`Local recording recovery could not run. ${apiMessage(cause)}`); }).finally(() => { if (alive) void refreshRecordingList(); });
    return () => { alive = false; };
  }, [profile.id, signedIn, refreshRecordingList]);

  const recordingPreviewUrlRef = useRef<string | null>(null);
  useEffect(() => { recordingPreviewUrlRef.current = recordingPreview?.url || null; }, [recordingPreview?.url]);
  useEffect(() => () => { recordingEngineRef.current?.close(); if (recordingPreviewUrlRef.current) URL.revokeObjectURL(recordingPreviewUrlRef.current); }, []);

  const mediaPreferenceKey = (classroomId: string) => `nexora_classroom_media:${classroomId}:${profile.id}`;
  const saveMediaPreference = (classroomId: string, media: 'camera' | 'microphone', enabled: boolean) => {
    try {
      const key = mediaPreferenceKey(classroomId);
      const saved = JSON.parse(sessionStorage.getItem(key) || '{}');
      sessionStorage.setItem(key, JSON.stringify({ ...saved, [media]: enabled }));
    } catch { /* Media can still be used when temporary storage is unavailable. */ }
  };

  const applyPresentationAnnotations = (presentation: ClassroomDetails['presentation']) => {
    presentationRef.current = presentation;
    if (presentation && Number(presentation.code_version || 0) >= codeVersionRef.current) codeVersionRef.current = Number(presentation.code_version || 0);
    if (!presentation) { annotationVersionRef.current = 0; presentationVersionRef.current = -1; setAnnotations([]); return; }
    if (shouldApplyAnnotationSnapshot(presentationVersionRef.current, annotationVersionRef.current, presentation.version, presentation.annotation_version || 0)) {
      presentationVersionRef.current = presentation.version;
      annotationVersionRef.current = presentation.annotation_version || 0;
      setAnnotations(presentation.annotation_state || []);
    }
  };

  useEffect(() => {
    classroomLayoutManagersRef.current = new Set((details?.members || []).filter((member) => member.role === 'host' || member.role === 'teacher').map((member) => member.user_id));
  }, [details?.members]);

  useEffect(() => {
    annotationVersionRef.current = 0; presentationVersionRef.current = -1;
    annotationQueueRef.current = Promise.resolve(); presentationRef.current = null; setAnnotations([]); codeVersionRef.current = 0; codeQueueRef.current = Promise.resolve(); setCodeConflict(false); setSpotlightId(null); setParticipantPage(0); setExpandedStage(false);
  }, [active?.classroom.id]);
  useEffect(() => {
    const classroomId = active?.classroom.id;
    if (!classroomId) { setRememberedBoard(null); return; }
    try {
      const stored = JSON.parse(sessionStorage.getItem(`nexora_classroom_board:${classroomId}`) || 'null');
      setRememberedBoard(stored?.boardId ? { classroomId, boardId: stored.boardId, shareToken: stored.shareToken || undefined } : null);
    } catch { setRememberedBoard(null); }
  }, [active?.classroom.id]);
  useEffect(() => {
    const presentation = details?.presentation;
    if (!active || presentation?.mode !== 'smartboard' || !presentation.board_id) return;
    const remembered = { classroomId: active.classroom.id, boardId: presentation.board_id, shareToken: presentation.share_token || undefined };
    setRememberedBoard(remembered);
    try { sessionStorage.setItem(`nexora_classroom_board:${active.classroom.id}`, JSON.stringify({ boardId: remembered.boardId, shareToken: remembered.shareToken })); } catch { /* The mounted board still preserves this session if storage is unavailable. */ }
  }, [active?.classroom.id, details?.presentation?.mode, details?.presentation?.board_id, details?.presentation?.share_token]);
  const [roomRevision, setRoomRevision] = useState(0);
  const clockNow = useLiveClockNow(Boolean(active));
  const now = clockNow.getTime();
  const priorPresentation = useRef<ClassroomDetails['presentation']>(null);
  const restoringScreenRef = useRef<Promise<void> | null>(null);
  const sending = useRef(false);

  const refreshDetails = useCallback(async () => {
    if (!active) return;
    const next = await classroomService.details(active.classroom.id);
    setActive((current) => current && current.membership.role !== next.membership.role ? { ...current, membership: next.membership } : current);
    setDetails(next); setHandRaised(Boolean(next.membership.hand_raised));
    applyPresentationAnnotations(next.presentation);
    const presenter = next.members.find((member) => member.user_id === next.presentation?.presenter_id);
    setPresenterName(presenter?.user_id === profile.id ? 'You' : presenter?.user_id || 'Teacher');
  }, [active?.classroom.id, profile.id]);

  const restorePreviousPresentation = useCallback(() => {
    if (!active) return Promise.resolve();
    if (restoringScreenRef.current) return restoringScreenRef.current;
    const previous = priorPresentation.current;
    const roomId = active.classroom.id;
    const restore = (async () => {
      if (previous?.mode === 'smartboard' && previous.board_id) await classroomService.present(roomId, 'smartboard', previous.board_id, previous.share_token || undefined);
      else await classroomService.present(roomId, previous?.mode === 'code' ? 'code' : 'meeting');
      await refreshDetails();
    })().finally(() => { restoringScreenRef.current = null; priorPresentation.current = null; });
    restoringScreenRef.current = restore;
    return restore;
  }, [active?.classroom.id, refreshDetails]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const load = async () => { try { const next = await classroomService.details(active.classroom.id); if (alive && next.classroom.status === 'ended') { sessionStorage.removeItem('nexora_active_classroom'); sessionStorage.removeItem(mediaPreferenceKey(active.classroom.id)); sessionStorage.removeItem(`nexora_classroom_board:${active.classroom.id}`); setRememberedBoard(null); setError('The host ended this classroom. You can no longer rejoin it.'); setActive(null); setDetails(null); if (window.location.pathname.startsWith('/classroom')) window.history.replaceState(window.history.state, '', '/classroom'); return; } if (alive) { setActive((current) => current && current.membership.role !== next.membership.role ? { ...current, membership: next.membership } : current); setDetails(next); setHandRaised(Boolean(next.membership.hand_raised)); applyPresentationAnnotations(next.presentation); } } catch (cause) { if (alive) setError(apiMessage(cause)); } };
    void load();
    const timer = window.setInterval(() => { void load(); }, 4500);
    return () => { alive = false; window.clearInterval(timer); };
  }, [active]);

  useEffect(() => {
    const presentation = details?.presentation;
    const url = new URL(window.location.href);
    // The classroom URL is the durable entry point. The active presentation is
    // restored from the authenticated classroom session, so putting a
    // revocable Smart Board share token in the URL creates stale links.
    if (url.searchParams.has('meetBoard') && !url.searchParams.has('smartBoard') || url.searchParams.has('meetShare')) {
      url.searchParams.delete('meetBoard'); url.searchParams.delete('meetShare');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [details?.presentation?.mode, details?.presentation?.board_id]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let current: Room | null = null;
    setConnection('connecting'); setError('');
    setMediaMessage('');
    void (async () => {
      try {
        const credentials = await classroomService.token(active.classroom.id, profile.displayName);
        if (cancelled) return;
        current = new Room({ adaptiveStream: true, dynacast: true });
        const update = () => { setRoom((existing) => { if (current && existing !== current) return current; return existing; }); setRoomRevision((value) => value + 1); };
        current.on(RoomEvent.ParticipantConnected, (participant) => {
          update();
          if (canManageClassroomMember(active.membership) && recordingEngineRef.current) void current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ active: true })), { reliable: true, topic: 'nexora-classroom-recording', destinationIdentities: [participant.identity] });
        })
          .on(RoomEvent.ParticipantDisconnected, update)
          .on(RoomEvent.TrackSubscribed, update)
          .on(RoomEvent.TrackUnsubscribed, update)
          .on(RoomEvent.TrackPublished, update)
          .on(RoomEvent.TrackUnpublished, update)
          .on(RoomEvent.LocalTrackUnpublished, (publication) => {
            update();
            if (publication.source === Track.Source.ScreenShare) {
              setScreenOn(false);
              void restorePreviousPresentation().catch((cause) => setError(apiMessage(cause)));
            }
          })
          .on(RoomEvent.DataReceived, (payload, sender, _kind, topic) => {
            if (topic === 'nexora-classroom-layout') {
              if (!sender || !classroomLayoutManagersRef.current.has(sender.identity)) return;
              try { const message = JSON.parse(new TextDecoder().decode(payload)); if (typeof message.expanded === 'boolean') setExpandedStage(message.expanded); } catch { /* Ignore malformed layout notices. */ }
              return;
            }
            if (topic === 'nexora-classroom-recording' && sender) {
              try { const message = JSON.parse(new TextDecoder().decode(payload)); if (typeof message.active === 'boolean') setRemoteRecording(message.active); } catch { /* Ignore malformed status notices. */ }
              return;
            }
            if (!sender || sender.identity !== presentationRef.current?.presenter_id) return;
            try {
              const message = JSON.parse(new TextDecoder().decode(payload));
              if (topic === 'nexora-screen-annotations' && Array.isArray(message.annotations) && Number.isSafeInteger(message.version)) {
                annotationVersionRef.current = Math.max(annotationVersionRef.current, message.version);
                setAnnotations(message.annotations as ScreenAnnotation[]);
              } else if (topic === 'nexora-classroom-code' && message.code && Number.isSafeInteger(message.version) && message.version > codeVersionRef.current) {
                codeVersionRef.current = message.version;
                setDetails((current) => current?.presentation ? { ...current, presentation: { ...current.presentation, code_state: message.code, code_version: message.version } } : current);
              }
            } catch { setError('A screen annotation update could not be read.'); }
          })
          .on(RoomEvent.ActiveSpeakersChanged, (speakers) => { setActiveSpeakers(new Set(speakers.map((speaker) => speaker.identity))); update(); })
          .on(RoomEvent.ConnectionStateChanged, (state) => setConnection(state === 'connected' ? 'connected' : state === 'reconnecting' ? 'reconnecting' : state === 'disconnected' ? 'disconnected' : 'connecting'))
          .on(RoomEvent.Disconnected, () => { setConnection('disconnected'); update(); });
        await current.connect(credentials.url, credentials.token, { autoSubscribe: false });
        if (cancelled) { current.disconnect(); return; }
        setRoom(current); setConnection('connected');
        try {
          const preferences = JSON.parse(sessionStorage.getItem(mediaPreferenceKey(active.classroom.id)) || '{}');
          if (preferences.camera || preferences.microphone) {
            const results = await Promise.allSettled([
              preferences.camera ? current.localParticipant.setCameraEnabled(true) : Promise.resolve(),
              preferences.microphone ? current.localParticipant.setMicrophoneEnabled(true) : Promise.resolve()
            ]);
            setCameraOn(preferences.camera && results[0].status === 'fulfilled');
            setMicOn(preferences.microphone && results[1].status === 'fulfilled');
            if (results.some((result, index) => result.status === 'rejected' && (index === 0 ? preferences.camera : preferences.microphone))) {
              setMediaMessage('You rejoined the classroom. Allow camera or microphone access again to restore the devices you were using.');
            }
          }
        } catch { /* Do not block the meeting if prior device preferences cannot be read. */ }
      } catch (cause) {
        if (!cancelled) {
          setConnection('disconnected');
          const message = apiMessage(cause);
          if (/livekit.*not configured|self-hosted livekit/i.test(message)) setMediaMessage('Classroom is active. Audio/video is unavailable because the LiveKit server has not been configured.');
          else setError(message);
        }
      }
    })();
    return () => { cancelled = true; current?.disconnect(); setRoom((existing) => existing === current ? null : existing); };
  }, [active?.classroom.id, profile.displayName, restorePreviousPresentation]);

  const enterRoom = async (joined: ActiveRoom, updateLocation = true) => {
    setActive(joined); setDetails(null); setError('');
    sessionStorage.setItem('nexora_active_classroom', joined.classroom.meeting_code);
    setCode(joined.classroom.meeting_code);
    const roomPath = `/classroom/${joined.classroom.meeting_code}`;
    if (updateLocation && window.location.pathname !== roomPath) window.history.pushState({ tab: 'classroom' }, '', roomPath);
  };
  const createRoom = async () => {
    setBusy(true); setError('');
    try { const result = await classroomService.create(title); setCode(result.classroom.meeting_code); await enterRoom(result); }
    catch (cause) { setError(apiMessage(cause)); }
    finally { setBusy(false); }
  };
  const joinRoom = async () => {
    setBusy(true); setError('');
    try { const result = await classroomService.join(code); await enterRoom(result); }
    catch (cause) { setError(apiMessage(cause)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!signedIn || !recoveryCode || recoveryAttempted.current || active) return;
    recoveryAttempted.current = true;
    let cancelled = false;
    setBusy(true); setError('');
    void classroomService.join(recoveryCode).then((result) => {
      if (!cancelled) return enterRoom(result, false);
    }).catch((cause) => {
      if (cancelled) return;
      sessionStorage.removeItem('nexora_active_classroom');
      setError(`This meeting could not be restored. ${apiMessage(cause)}`);
      if (/^\/classroom\/[A-HJ-NP-Z2-9]{8}$/i.test(window.location.pathname)) window.history.replaceState(window.history.state, '', '/classroom');
    }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [signedIn, recoveryCode]);
  const closeRoom = async (endForEveryone = false) => {
    if (!active) return;
    if (recordingEngineRef.current) {
      try { const finished = await recordingEngineRef.current.stop(); recordingEngineRef.current = null; setRecording(finished); setRecordingChoice(finished); await refreshRecordingList(); }
      catch (cause) { setError(`Recording could not be finalized; it remains in local recovery storage. ${apiMessage(cause)}`); }
      return;
    }
    setBusy(true); setError('');
    try {
      if (endForEveryone && active.membership.role === 'host') await classroomService.end(active.classroom.id);
      else await classroomService.leave(active.classroom.id);
      room?.disconnect(); setRoom(null); setActive(null); setDetails(null); setCameraOn(false); setMicOn(false); setScreenOn(false);
      sessionStorage.removeItem('nexora_active_classroom');
      sessionStorage.removeItem(mediaPreferenceKey(active.classroom.id));
      if (endForEveryone && active.membership.role === 'host') sessionStorage.removeItem(`nexora_classroom_board:${active.classroom.id}`);
      window.history.replaceState({}, '', '/classroom');
    } catch (cause) { setError(apiMessage(cause)); }
    finally { setBusy(false); }
  };
  const startClassroomRecording = async () => {
    if (!active || !room || !canManageClassroomMember(active.membership) || recordingEngineRef.current || recordingWorking) return;
    setRecordingWorking(true); setError('');
    try {
      const engine = await ClassroomRecordingEngine.start({ room, classroomId: active.classroom.id, classroomTitle: active.classroom.title, ownerId: profile.id, includeTeacherMicrophone: includeTeacherMic, includeDisplayAudio }, (snapshot) => {
        setRecording(snapshot);
        setRecordingList((current) => [snapshot, ...current.filter((item) => item.id !== snapshot.id)].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)));
        if (snapshot.status === 'ready') { recordingEngineRef.current = null; setRecordingChoice(snapshot); void refreshRecordingList(); }
      }, (cause) => setError(cause.message));
      recordingEngineRef.current = engine; setRecording(engine.snapshot);
      await refreshRecordingList();
      await room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ active: true })), { reliable: true, topic: 'nexora-classroom-recording' });
    } catch (cause) { setError(`Classroom recording could not start. ${apiMessage(cause)}`); }
    finally { setRecordingWorking(false); }
  };
  const finishClassroomRecording = async () => {
    const engine = recordingEngineRef.current;
    if (!engine) return;
    setRecordingWorking(true);
    try {
      const finished = await engine.stop(); recordingEngineRef.current = null; setRecording(finished); setRecordingChoice(finished); await refreshRecordingList();
      await room?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ active: false })), { reliable: true, topic: 'nexora-classroom-recording' });
    } catch (cause) { setError(`Recording could not be finalized. Its saved chunks remain in local recovery storage. ${apiMessage(cause)}`); }
    finally { setRecordingWorking(false); }
  };
  const saveRecordingChoice = async () => {
    if (!recordingChoice) return;
    setRecordingWorking(true);
    try { await saveRecordingToDevice(recordingChoice); setRecordingChoice(null); setRecording((current) => current?.id === recordingChoice.id ? { ...current, status: 'saved' } : current); await refreshRecordingList(); setError(''); }
    catch (cause) { if (cause instanceof DOMException && cause.name === 'AbortError') return; setError(`Could not save the classroom recording. It remains in your local recording library. ${apiMessage(cause)}`); }
    finally { setRecordingWorking(false); }
  };
  const keepRecordingLocal = async () => {
    if (!recordingChoice) return;
    if (!window.confirm(`Discard “${recordingChoice.classroomTitle}” and permanently delete its local recording chunks?`)) return;
    setRecordingWorking(true);
    try { await deleteClassroomRecording(recordingChoice.id); setRecordingChoice(null); setRecording((current) => current?.id === recordingChoice.id ? null : current); await refreshRecordingList(); }
    finally { setRecordingWorking(false); }
  };
  const renameRecording = async (item: ClassroomRecording) => {
    const title = window.prompt('Recording title', item.classroomTitle);
    if (title === null || !title.trim()) return;
    try { const renamed = await renameClassroomRecording(item, title); setRecordingList((current) => current.map((entry) => entry.id === item.id ? renamed : entry)); }
    catch (cause) { setError(`Recording could not be renamed. ${apiMessage(cause)}`); }
  };
  const previewClassroomRecording = async (item: ClassroomRecording) => {
    try {
      if (recordingPreview) URL.revokeObjectURL(recordingPreview.url);
      const blob = await readRecordingBlob(item.id, item.mimeType); setRecordingPreview({ id: item.id, url: URL.createObjectURL(blob) });
    } catch (cause) { setError(`This recording preview could not be opened. ${apiMessage(cause)}`); }
  };
  const discardClassroomRecording = async (item: ClassroomRecording) => {
    if (!window.confirm(`Permanently delete the local recording “${item.classroomTitle}” from this browser?`)) return;
    try { await deleteClassroomRecording(item.id); if (recordingPreview?.id === item.id) { URL.revokeObjectURL(recordingPreview.url); setRecordingPreview(null); } await refreshRecordingList(); }
    catch (cause) { setError(`Recording could not be deleted. ${apiMessage(cause)}`); }
  };
  const toggleCamera = async () => {
    if (!room) return;
    try { await room.localParticipant.setCameraEnabled(!cameraOn); setCameraOn(!cameraOn); if (active) saveMediaPreference(active.classroom.id, 'camera', !cameraOn); }
    catch (cause) { setError(`Camera could not start. Check browser permission and device. ${apiMessage(cause)}`); }
  };
  const toggleMic = async () => {
    if (!room) return;
    try { await room.localParticipant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); if (active) saveMediaPreference(active.classroom.id, 'microphone', !micOn); }
    catch (cause) { setError(`Microphone could not start. Check browser permission and device. ${apiMessage(cause)}`); }
  };
  const setPresentationMode = async (mode: 'meeting' | 'smartboard' | 'code' | 'screen', boardId?: string, shareToken?: string) => {
    if (!active) return;
    if (mode === 'code') setCodeWorkspaceVisited(true);
    presentationRequestRef.current = presentationRequestRef.current.catch(() => undefined).then(async () => {
      await classroomService.present(active.classroom.id, mode, boardId, shareToken);
      await refreshDetails();
    });
    return presentationRequestRef.current;
  };
  const setBoardPermissionMode = async (boardPermissionMode: ClassroomBoardPermissionMode) => {
    if (!active) return;
    try { await classroomService.setBoardPermissionMode(active.classroom.id, boardPermissionMode); await refreshDetails(); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const saveSharedCode = (next: ClassroomCodeState) => {
    if (!active || (!canManageClassroomMember(active.membership) && !active.membership.can_edit_code)) return;
    setDetails((current) => current?.presentation ? { ...current, presentation: { ...current.presentation, code_state: next } } : current);
    setCodeConflict(false);
    codeQueueRef.current = codeQueueRef.current.then(async () => {
      try {
        const saved = await classroomService.saveCode(active.classroom.id, next, codeVersionRef.current);
        codeVersionRef.current = saved.version;
        if (room) {
          const payload = new TextEncoder().encode(JSON.stringify({ code: saved.code, version: saved.version }));
          await room.localParticipant.publishData(payload, { reliable: true, topic: 'nexora-classroom-code' });
        }
        setDetails((current) => current?.presentation ? { ...current, presentation: { ...current.presentation, code_state: saved.code, code_version: saved.version } } : current);
      } catch (cause) {
        setCodeConflict(true); setError(apiMessage(cause));
        await refreshDetails().catch(() => undefined);
      }
    });
  };
  const toggleScreen = async () => {
    if (!room || !active) return;
    try {
      if (!screenOn) {
        priorPresentation.current = details?.presentation || null;
        restoringScreenRef.current = null;
        const publication = await (room.localParticipant as LocalParticipant).setScreenShareEnabled(true);
        if (!publication) return;
        setScreenOn(true);
        await setPresentationMode('screen');
      } else {
        await room.localParticipant.setScreenShareEnabled(false); setScreenOn(false);
        await restorePreviousPresentation();
      }
    } catch (cause) { setError(`Screen sharing could not start or stop. ${apiMessage(cause)}`); }
  };
  const openBoardPicker = async () => {
    setError('');
    try { const result = await whiteboardService.listBoards(); setBoards(result.filter((board) => board.owner_id === profile.id)); setShowBoards(true); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const openOrResumeBoard = async () => {
    if (active && rememberedBoard?.classroomId === active.classroom.id && details?.presentation?.mode !== 'smartboard') {
      await setPresentationMode('smartboard', rememberedBoard.boardId);
      return;
    }
    await openBoardPicker();
  };
  const presentBoard = async (board: WhiteboardRecord) => {
    if (!active) return;
    setBusy(true); setError('');
    try {
      await setPresentationMode('smartboard', board.id); setShowBoards(false);
    } catch (cause) { setError(apiMessage(cause)); }
    finally { setBusy(false); }
  };
  const createAndPresentBoard = async () => {
    if (!active || busy) return;
    setBusy(true); setError('');
    try {
      const board = await whiteboardService.createBoard(`${active.classroom.title || 'Classroom'} board`);
      await setPresentationMode('smartboard', board.id);
      setShowBoards(false);
    } catch (cause) { setError(apiMessage(cause)); }
    finally { setBusy(false); }
  };
  const toggleHand = async () => {
    if (!active) return;
    try { const result = await classroomService.raiseHand(active.classroom.id, !handRaised); setHandRaised(result.handRaised); await refreshDetails(); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const toggleRoomLock = async () => {
    if (!active || !details) return;
    try { await classroomService.lock(active.classroom.id, !details.classroom.is_locked); await refreshDetails(); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const changeMemberRole = async (member: ClassroomMember) => {
    if (!active) return;
    const role = member.role === 'teacher' ? 'student' : 'teacher';
    try { await classroomService.setMemberRole(active.classroom.id, member.user_id, role); await refreshDetails(); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const changeCodeAccess = async (member: ClassroomMember) => {
    if (!active || active.membership.role !== 'host') return;
    try { await classroomService.setCodeAccess(active.classroom.id, member.user_id, !member.can_edit_code); await refreshDetails(); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const changeBoardAccess = async (member: ClassroomMember) => {
    if (!active || active.membership.role !== 'host') return;
    try { await classroomService.setBoardAccess(active.classroom.id, member.user_id, !member.can_edit_board); await refreshDetails(); }
    catch (cause) { setError(apiMessage(cause)); }
  };
  const commitAnnotations = (next: ScreenAnnotation[]) => {
    if (!active || !room || details?.presentation?.presenter_id !== profile.id) return;
    setAnnotations(next);
    annotationQueueRef.current = annotationQueueRef.current.then(async () => {
      try {
        const saved = await classroomService.saveAnnotations(active.classroom.id, next, annotationVersionRef.current);
        annotationVersionRef.current = saved.version;
        const payload = new TextEncoder().encode(JSON.stringify({ annotations: saved.annotations, version: saved.version }));
        await room.localParticipant.publishData(payload, { reliable: true, topic: 'nexora-screen-annotations' });
        setAnnotations(saved.annotations);
        const laser = saved.annotations.filter((annotation) => annotation.tool === 'laser');
        if (laser.length) window.setTimeout(() => {
          const remaining = saved.annotations.filter((annotation) => annotation.tool !== 'laser' || !laser.some((item) => item.id === annotation.id));
          if (remaining.length !== saved.annotations.length) commitAnnotations(remaining);
        }, 900);
      } catch (cause) { setError(apiMessage(cause)); }
    });
  };
  const sendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active || !chatInput.trim() || sending.current) return;
    sending.current = true;
    const content = chatInput.trim(); setChatInput('');
    try { await classroomService.sendMessage(active.classroom.id, content, profile.displayName); await refreshDetails(); }
    catch (cause) { setChatInput(content); setError(apiMessage(cause)); }
    finally { sending.current = false; }
  };
  const copyInvite = async () => {
    if (!active) return;
    const url = new URL(`/classroom/${active.classroom.meeting_code}`, window.location.origin);
    try { await writeClipboard(url.toString()); setToolsNotice('Classroom invite link copied.'); }
    catch { setError('The invitation link is ready in the address bar but clipboard access was blocked.'); }
  };
  const shareClassroom = async () => {
    if (!active) return;
    const url = new URL(`/classroom/${active.classroom.meeting_code}`, window.location.origin);
    try {
      if (navigator.share) {
        await navigator.share({ title: active.classroom.title || 'NEXORA Live Classroom', text: 'Join my live classroom', url: url.toString() });
        setToolsNotice('Classroom invitation shared.');
      } else {
        await writeClipboard(url.toString());
        setToolsNotice('Classroom invite link copied.');
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') return;
      try { await writeClipboard(url.toString()); setToolsNotice('Classroom invite link copied.'); }
      catch { setError('Could not share or copy the classroom invite. Check browser sharing and clipboard permissions.'); }
    }
  };
  const copyRoomCode = async () => {
    if (!active) return;
    try { await writeClipboard(active.classroom.meeting_code); setToolsNotice('Room code copied.'); setError(''); }
    catch (cause) { setError(`The room code could not be copied. ${apiMessage(cause)}`); }
  };
  const participants = useMemo(() => room ? [room.localParticipant, ...room.remoteParticipants.values()] : [], [room, details?.members.length, roomRevision]);
  const sortedMessages = details?.chat || [];
  const presentation = details?.presentation;
  const orderedParticipants = useMemo(() => [...participants].sort((a, b) => Number(b.identity === presentation?.presenter_id) - Number(a.identity === presentation?.presenter_id)), [participants, presentation?.presenter_id]);
  // Keep media rendering bounded for large classes while the roster remains scrollable.
  const participantPageSize = 48;
  const visibleParticipants = orderedParticipants.slice(0, participantPageSize);
  const visibleMembers = (details?.members || []).slice(participantPage * participantPageSize, (participantPage + 1) * participantPageSize);
  const spotlightParticipant = spotlightId ? participants.find((participant) => participant.identity === spotlightId) : undefined;
  useEffect(() => {
    if (!room) return;
    const presenterId = details?.presentation?.presenter_id;
    const prioritySpeaker = [...activeSpeakers][0];
    const visibleIds = new Set(participants.slice(participantPage * 8, (participantPage + 1) * 8).map((participant) => participant.identity));
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        if (publication.kind === Track.Kind.Audio) { publication.setSubscribed(true); continue; }
        const priority = participant.identity === presenterId || participant.identity === spotlightId || participant.identity === prioritySpeaker;
        const visible = visibleIds.has(participant.identity);
        const share = publication.source === Track.Source.ScreenShare && participant.identity === presenterId;
        publication.setSubscribed(priority || visible || share);
        if (priority || share) publication.setVideoQuality(VideoQuality.HIGH);
        else if (visible) publication.setVideoQuality(VideoQuality.MEDIUM);
      }
    }
  }, [room, roomRevision, details?.presentation?.presenter_id, spotlightId, participantPage, activeSpeakers]);

  if (!signedIn) return <section className="mx-auto max-w-4xl rounded-3xl border border-slate-800 bg-slate-950 p-8 text-center text-white"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-cyan-400/10 text-cyan-300"><Video /></div><h1 className="mt-4 text-2xl font-black">NEXORA Live Classroom</h1><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-400">Sign in to create or join a classroom. The Smart Board remains available independently in guest mode.</p><button onClick={onSignIn} className="mt-5 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950">Sign in to continue</button></section>;

  if (!active) return <section className="mx-auto max-w-5xl space-y-6 text-white">
    <header className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-6 sm:p-9"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-cyan-300"><Video size={16} />NEXORA Live Classroom</div><h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Teach together, live.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">Create a private classroom or join with an invitation code. Camera and microphone stay off until you turn them on.</p></header>
    <div className="grid gap-5 lg:grid-cols-2"><form onSubmit={(event) => { event.preventDefault(); void createRoom(); }} className="rounded-2xl border border-slate-800 bg-slate-900 p-6"><div className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-400/10 text-cyan-300"><Plus /></div><h2 className="mt-4 text-xl font-bold">Create a classroom</h2><p className="mt-1 text-sm text-slate-400">You’ll be the host. Share the code to invite students.</p><label className="mt-5 block text-xs font-semibold text-slate-300">Classroom name<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-sm text-white outline-none focus:border-cyan-400" /></label><label className="mt-4 flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300"><input type="checkbox" checked={recordOnStart} onChange={(event) => setRecordOnStart(event.target.checked)} className="mt-0.5 accent-cyan-400" /><span><strong className="text-white">Enable classroom recording</strong><span className="mt-1 block text-slate-400">Off by default. After entering, choose a screen/window and start recording. Nothing is sent to cloud storage.</span></span></label><button disabled={busy || !title.trim()} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}Create classroom</button></form>
      <form onSubmit={(event) => { event.preventDefault(); void joinRoom(); }} className="rounded-2xl border border-slate-800 bg-slate-900 p-6"><div className="grid h-11 w-11 place-items-center rounded-xl bg-violet-400/10 text-violet-300"><Users /></div><h2 className="mt-4 text-xl font-bold">Join a classroom</h2><p className="mt-1 text-sm text-slate-400">Enter the 8-character code shared by your teacher.</p><label className="mt-5 block text-xs font-semibold text-slate-300">Meeting code<input autoComplete="off" value={code} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 8))} maxLength={8} placeholder="ABCD2345" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 font-mono text-lg uppercase tracking-[0.25em] text-white outline-none focus:border-violet-400" /></label><button disabled={busy || code.length !== 8} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-violet-300 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? <Loader2 className="animate-spin" size={16} /> : <Users size={16} />}Join classroom</button></form></div>
    {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 text-sm text-rose-200">{error}</p>}
    <p className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs leading-5 text-slate-400">Classroom creation, invitations, and joining work independently of audio/video. LiveKit media status is checked after you enter the room.</p>
    <RecoveredRecordingNotice recordings={recordingList} onSave={(item) => setRecordingChoice(item)} onDelete={(item) => void discardClassroomRecording(item)} />
    <ClassroomRecordingLibrary recordings={recordingList} onRefresh={() => void refreshRecordingList()} onPreview={(item) => void previewClassroomRecording(item)} onSave={(item) => { setRecordingChoice(item); }} onRename={(item) => void renameRecording(item)} onDelete={(item) => void discardClassroomRecording(item)} />
    {recordingPreview && <RecordingPreview url={recordingPreview.url} onClose={() => { URL.revokeObjectURL(recordingPreview.url); setRecordingPreview(null); }} />}
    {recordingChoice && <RecordingDecision recording={recordingChoice} busy={recordingWorking} onSave={() => void saveRecordingChoice()} onKeep={() => void keepRecordingLocal()} />}
  </section>;

  const isHost = active.membership.role === 'host';
  const canShareScreen = active.membership.role === 'host' || active.membership.role === 'teacher' || active.membership.can_share_screen;
  const canAnnotateScreen = Boolean(room && (active.membership.role === 'host' || active.membership.role === 'teacher') && presentation?.mode === 'screen' && presentation.presenter_id === profile.id);
  // Classroom membership authorizes this board; standalone share tokens are optional.
  const presentationBoard = presentation?.mode === 'smartboard' && Boolean(presentation.board_id);
  const boardForClass = presentationBoard && presentation?.board_id
    ? { classroomId: active.classroom.id, boardId: presentation.board_id, shareToken: presentation.share_token }
    : rememberedBoard?.classroomId === active.classroom.id ? rememberedBoard : null;
  const presentingParticipant = presentation?.presenter_id ? participants.find((participant) => participant.identity === presentation.presenter_id) : undefined;
  const teacherId = details?.members.find((member) => member.role === 'host')?.user_id || details?.members.find((member) => member.role === 'teacher')?.user_id || presentation?.presenter_id;
  const teacherParticipant = participants.find((participant) => participant.identity === teacherId) || presentingParticipant;
  const storedCodeState = presentation?.code_state || DEFAULT_CLASSROOM_CODE;
  // Older database defaults stored the two characters "\n" instead of a
  // real line break, which makes the starter Python program fail to parse.
  const codeState = storedCodeState.source === 'print("Hello, classroom!")\\n'
    ? { ...storedCodeState, source: 'print("Hello, classroom!")\n', stdout: '', stderr: '', status: 'READY', diagnostics: '' }
    : storedCodeState;
  const isTeacher = canManageClassroomMember(active.membership);
  const isCodeWorkspace = presentation?.mode === 'code';
  const elapsedSeconds = Math.max(0, (now - Date.parse(active.classroom.created_at)) / 1000);
  const classTimer = formatClassDuration(elapsedSeconds);
  const compactClassTimer = elapsedSeconds >= 3600 ? classTimer.slice(0, 5) : classTimer.slice(3);
  const nativeClock = clockNow.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: !is24Hour });
  const toggleExpandedWorkspace = () => {
    const expanded = !expandedStage;
    setExpandedStage(expanded);
    if (isTeacher && room) {
      const payload = new TextEncoder().encode(JSON.stringify({ expanded }));
      void room.localParticipant.publishData(payload, { reliable: true, topic: 'nexora-classroom-layout' }).catch((cause) => setError(apiMessage(cause)));
    }
  };
  return <section className="relative mx-auto flex h-full min-h-0 w-full max-w-none flex-col gap-3 overflow-hidden p-2 text-white sm:p-3">
    <header className="pointer-events-none absolute inset-x-0 top-4 z-50 flex min-h-11 items-center justify-between gap-2 px-2 sm:px-3">
      <button onClick={() => setSidebarOpen((open) => !open)} aria-label={`${participants.length} class participants. ${sidebarOpen ? 'Hide' : 'Show'} participants panel`} aria-pressed={sidebarOpen} title={`${participants.length} participants in this room`} className="pointer-events-auto inline-flex h-11 items-center gap-2 rounded-full border border-slate-500 bg-white px-2 text-xs font-extrabold text-slate-950 shadow-xl transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 sm:px-3"><Users size={15}/><span className="hidden sm:inline">Class participants</span><span className="sm:hidden">Class</span><span className="grid h-6 min-w-6 place-items-center rounded-full bg-cyan-100 px-1 font-mono tabular-nums">{participants.length}</span></button>
      <div className="pointer-events-auto mr-2 flex shrink-0 items-center gap-2 sm:mr-4">
        <div role="timer" aria-label={`Live class duration ${classTimer}`} title={`Live class duration · ${classTimer}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-500 bg-white text-slate-950 shadow-xl"><span className="flex flex-col items-center leading-none"><Timer size={13} className="mb-0.5 text-rose-600"/><span className="font-mono text-[8px] font-extrabold tabular-nums">{compactClassTimer}</span></span></div>
        <div role="timer" aria-label={`Device clock ${nativeClock}`} title={`${nativeClock} · device time${timeZone ? ` · ${timeZone}` : ''}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-500 bg-white text-slate-950 shadow-xl"><span className="flex flex-col items-center leading-none"><Clock size={13} className="mb-0.5 text-cyan-700"/><span className="max-w-[38px] truncate font-mono text-[7px] font-extrabold tabular-nums">{nativeClock}</span></span></div>
      <div className="relative">
        <button onClick={() => setToolsOpen((open) => !open)} aria-label="Classroom tools" title="Classroom tools" aria-expanded={toolsOpen} aria-haspopup="menu" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-500 bg-white text-slate-950 shadow-xl transition hover:scale-105 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 motion-reduce:transform-none"><MoreHorizontal size={20}/></button>
        {toolsOpen && <div role="menu" aria-label="Classroom tools" className="absolute right-0 top-12 z-[60] max-h-[min(78dvh,44rem)] w-[min(21rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-slate-400 bg-white p-2 font-bold text-slate-950 shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none">
          <div className="border-b border-slate-300 px-3 py-2"><div className="text-sm font-extrabold">Classroom tools</div><div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold text-slate-700"><span className={`h-2 w-2 rounded-full ${connection === 'connected' ? 'bg-emerald-500' : connection === 'reconnecting' ? 'bg-amber-500' : 'bg-rose-500'}`}/>{connection === 'connected' ? 'Live sync' : connection === 'reconnecting' ? 'Reconnecting' : connection === 'connecting' ? 'Connecting' : 'Disconnected'} · {details?.presentation?.mode === 'smartboard' ? 'Board saved' : 'Classroom'}<span className="inline-flex items-center gap-1 rounded-full bg-cyan-100 px-2 py-1 font-mono text-[10px] font-extrabold tabular-nums text-slate-950" title="Elapsed time since this classroom was created"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500 motion-reduce:animate-none"/>Class time {formatClassDuration((now - Date.parse(active.classroom.created_at)) / 1000)}</span></div></div>
          <div className="grid grid-cols-2 gap-1.5 border-b border-slate-300 p-2"><span className="self-center truncate rounded-lg bg-slate-100 px-2.5 py-2 font-mono text-[11px] font-bold tracking-wider text-slate-950" title={active.classroom.meeting_code}>Room · {active.classroom.meeting_code}</span><button role="menuitem" onClick={() => void copyRoomCode()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200">Copy room code</button><button role="menuitem" onClick={() => void copyInvite()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200"><Copy size={13} className="mr-1 inline"/>Copy invite link</button>{isHost && <button role="menuitem" onClick={() => void toggleRoomLock()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200">{details?.classroom.is_locked ? 'Unlock room' : 'Lock room'}</button>}</div>
          <div className="grid grid-cols-2 gap-1.5 border-b border-slate-300 p-2"><button role="menuitem" onClick={() => setSidebarOpen((open) => !open)} aria-pressed={sidebarOpen} className={`rounded-lg px-2 py-2 text-xs font-extrabold text-slate-950 ${sidebarOpen ? 'bg-cyan-100 hover:bg-cyan-200' : 'bg-slate-100 hover:bg-slate-200'}`}><Users size={13} className="mr-1 inline"/>Participants · {participants.length}</button><button role="menuitem" onClick={() => setChatOpen((open) => !open)} aria-pressed={chatOpen} className={`rounded-lg px-2 py-2 text-xs font-extrabold text-slate-950 ${chatOpen ? 'bg-cyan-100 hover:bg-cyan-200' : 'bg-slate-100 hover:bg-slate-200'}`}><MessageCircle size={13} className="mr-1 inline"/>{chatOpen ? 'Hide chat' : 'Show chat'}</button><button role="menuitem" disabled={!room} onClick={() => void toggleMic()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200 disabled:opacity-50">{micOn ? <Mic size={13} className="mr-1 inline"/> : <MicOff size={13} className="mr-1 inline"/>}{micOn ? 'Mute mic' : 'Unmute mic'}</button><button role="menuitem" disabled={!room} onClick={() => void toggleCamera()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200 disabled:opacity-50">{cameraOn ? <Camera size={13} className="mr-1 inline"/> : <CameraOff size={13} className="mr-1 inline"/>}{cameraOn ? 'Camera off' : 'Camera on'}</button><button role="menuitem" disabled={!canShareScreen || !room} onClick={() => void toggleScreen()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200 disabled:opacity-50"><MonitorUp size={13} className="mr-1 inline"/>{screenOn ? 'Stop screen share' : 'Share screen'}</button><button role="menuitem" onClick={() => void toggleHand()} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200"><Hand size={13} className="mr-1 inline"/>{handRaised ? 'Lower hand' : 'Raise hand'}</button></div>
          {isTeacher && <div className="grid grid-cols-2 gap-1.5 border-b border-slate-300 p-2"><button role="menuitem" onClick={() => void setPresentationMode('meeting').catch((cause) => setError(apiMessage(cause)))} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200">Meeting</button><button role="menuitem" onClick={() => void openOrResumeBoard().catch((cause) => setError(apiMessage(cause)))} className="rounded-lg bg-cyan-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-200"><Presentation size={13} className="mr-1 inline"/>Smart Board</button><button role="menuitem" onClick={() => void setPresentationMode('code').catch((cause) => setError(apiMessage(cause)))} className="rounded-lg bg-violet-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-violet-200"><Code2 size={13} className="mr-1 inline"/>Code Environment</button></div>}
          {boardForClass && isTeacher && <div className="grid grid-cols-2 gap-1.5 border-b border-slate-300 p-2"><button role="menuitem" onClick={() => void openBoardPicker()} className="rounded-lg border border-slate-300 bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200">Previous Smart Boards</button>{isHost && <><label className="flex flex-col gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-extrabold text-slate-950">Board access<select aria-label="Board access mode" value={presentation?.board_permission_mode || 'teacher_only'} onChange={(event) => void setBoardPermissionMode(event.target.value as ClassroomBoardPermissionMode)} className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-950"><option value="teacher_only">Teacher only</option><option value="view_only">View only</option><option value="collaborative">Collaborative</option></select></label><button role="menuitem" onClick={() => void shareClassroom()} className="rounded-lg bg-cyan-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-200"><Users size={13} className="mr-1 inline"/>Share</button><button role="menuitem" onClick={toggleExpandedWorkspace} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200"><Maximize2 size={13} className="mr-1 inline"/>{expandedStage ? 'Restore board size' : 'Expand board'}</button><button role="menuitem" onClick={() => void setPresentationMode('meeting').catch((cause) => setError(apiMessage(cause)))} className="rounded-lg bg-slate-100 px-2 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-200">Stop presenting</button></>}</div>}
          {toolsNotice && <p role="status" className="mx-2 mb-2 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-950">{toolsNotice}</p>}
          {isTeacher && <details className="relative z-auto max-w-full rounded-xl border border-rose-900/40 bg-slate-950 shadow-xl"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-xs font-semibold text-slate-200"><span className="flex items-center gap-2"><HardDrive size={15} className="text-rose-300"/>Recording class <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[9px] text-slate-400">LOCAL</span>{recordingEngineRef.current && <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] text-rose-200"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400"/>REC {formatRecordingDuration(recordingEngineRef.current.durationMs)}</span>}</span></summary><section className="max-h-[70dvh] overflow-auto border-t border-slate-800 p-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] text-slate-400">Records the selected screen and each subscribed LiveKit student microphone track. Teacher microphone is an explicit opt-in. Nothing is uploaded.</p>{recordingEngineRef.current && <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-400"><span>{recordingEngineRef.current.mimeType || 'Browser codec'} · {recordingEngineRef.current.videoSize.width}×{recordingEngineRef.current.videoSize.height}</span><span>{recordingEngineRef.current.remoteSourceCount} remote mic source{recordingEngineRef.current.remoteSourceCount === 1 ? '' : 's'}</span><span>Teacher mic {includeTeacherMic ? 'enabled by your choice' : 'off'}</span></div>}</div><div className="flex flex-wrap items-center gap-2">{!recordingEngineRef.current ? <button disabled={!room || recordingWorking} onClick={() => void startClassroomRecording()} className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-rose-950/40 transition duration-200 hover:scale-[1.02] hover:bg-rose-400 active:scale-95 disabled:opacity-50 motion-reduce:transform-none"><span className="absolute inset-0 animate-pulse bg-white/10 motion-reduce:animate-none"/>{recordingWorking ? <Loader2 size={14} className="relative animate-spin" /> : <span className="relative h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_12px_3px_rgba(255,255,255,.55)]"/>}<span className="relative">{recordingWorking ? 'Preparing…' : 'Start recording'}</span></button> : <><button onClick={() => recordingEngineRef.current?.isPaused ? recordingEngineRef.current.resume() : recordingEngineRef.current?.pause()} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs">{recordingEngineRef.current.isPaused ? <Play size={13} /> : <Pause size={13} />}{recordingEngineRef.current.isPaused ? 'Resume' : 'Pause'}</button><button onClick={() => void finishClassroomRecording()} disabled={recordingWorking} className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-3 py-2 text-xs text-rose-100"><Square size={12} />Stop</button></>}</div></div>{!recordingEngineRef.current && <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-800 pt-3"><label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={includeTeacherMic} onChange={(event) => setIncludeTeacherMic(event.target.checked)} className="accent-cyan-400" />Include teacher microphone (permission asked only after Start)</label><label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={includeDisplayAudio} onChange={(event) => setIncludeDisplayAudio(event.target.checked)} className="accent-cyan-400" />Include selected screen/tab audio</label><span className="text-[10px] text-slate-500">Display audio may duplicate call audio; it is off by default. Participants see a recording notice.</span></div>}{recordOnStart && !recording && <p className="mt-3 rounded-lg bg-cyan-950/30 p-2 text-[11px] text-cyan-100">Recording is enabled for this room, but remains off until you start it.</p>}</section></details>}
          <details className="shrink-0 rounded-xl border border-slate-800 bg-slate-950"><summary className="cursor-pointer px-3 py-2 text-[10px] font-semibold text-slate-400">Recording recovery and saved recordings</summary><div className="grid max-h-64 gap-2 overflow-auto p-2"><RecoveredRecordingNotice recordings={recordingList} onSave={(item) => setRecordingChoice(item)} onDelete={(item) => void discardClassroomRecording(item)} /><ClassroomRecordingLibrary recordings={recordingList} onRefresh={() => void refreshRecordingList()} onPreview={(item) => void previewClassroomRecording(item)} onSave={(item) => setRecordingChoice(item)} onRename={(item) => void renameRecording(item)} onDelete={(item) => void discardClassroomRecording(item)} /></div></details>
          <div className="border-t border-slate-800 p-2">{isHost ? <button role="menuitem" disabled={busy} onClick={() => { if (window.confirm('End this classroom for everyone? All participants will be disconnected.')) void closeRoom(true); }} className="w-full rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-2.5 text-left text-xs font-semibold text-rose-200 hover:bg-rose-950/60 disabled:opacity-50">{recordingEngineRef.current ? 'Stop recording & end for everyone' : 'End for everyone'}</button> : <button role="menuitem" disabled={busy} onClick={() => void closeRoom(false)} className="w-full rounded-lg border border-slate-700 px-3 py-2.5 text-left text-xs text-slate-200 disabled:opacity-50">Leave classroom</button>}</div>
        </div>}
      </div></div>
    </header>
    {error && <p role="alert" className="absolute left-3 right-3 top-16 z-40 flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/90 px-4 py-2 text-xs text-amber-100 shadow-lg backdrop-blur"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss" className="shrink-0"><X size={15} /></button></p>}
    {mediaMessage && <p role="status" className="absolute left-3 right-3 top-16 z-40 rounded-xl border border-amber-500/30 bg-amber-950/90 px-4 py-2 text-xs text-amber-100 shadow-lg backdrop-blur">{mediaMessage} The meeting code, invitation, chat, and room information remain available.</p>}
    {remoteRecording && !isTeacher && <p role="status" className="absolute left-3 top-16 z-30 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/90 px-4 py-2 text-xs text-rose-100 shadow-lg backdrop-blur"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />Teacher recording on their device</p>}
    {recordingPreview && <RecordingPreview url={recordingPreview.url} onClose={() => { URL.revokeObjectURL(recordingPreview.url); setRecordingPreview(null); }} />}
    {recordingChoice && <RecordingDecision recording={recordingChoice} busy={recordingWorking} onSave={() => void saveRecordingChoice()} onKeep={() => void keepRecordingLocal()} />}
    <div className={`grid min-h-0 min-w-0 ${expandedStage ? 'absolute inset-0 z-40 grid-cols-1 grid-rows-[minmax(0,1fr)] bg-slate-950 p-2' : `flex-1 grid-rows-[minmax(0,1fr)] gap-3 ${sidebarOpen || chatOpen ? 'grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(17rem,1.08fr)]' : 'grid-cols-1'}`}`}>
      <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
        <div className={`${isCodeWorkspace ? 'hidden' : 'min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl'}`}>
          {boardForClass && <div className={presentationBoard && !spotlightParticipant ? 'relative flex h-full min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-950 p-1' : 'hidden'} aria-hidden={!presentationBoard || Boolean(spotlightParticipant)}>{presentationBoard && isHost && presentation?.board_permission_mode === 'collaborative' && <p className="mb-2 px-1 text-[10px] text-slate-400">Grant editing to individual participants in the participant panel.</p>}<div className="min-h-0 flex-1 overflow-hidden"><Suspense fallback={<div className="grid h-full min-h-0 place-items-center text-sm text-slate-400"><Loader2 className="mr-2 inline animate-spin" size={16} />Opening the shared board…</div>}><EmbeddedMeetWorkspace key={active.classroom.id} profile={profile} theme={theme} onSignIn={onSignIn} classroomBoardId={boardForClass.boardId} classroomShareToken={boardForClass.shareToken || undefined} classroomCanEdit={canEditPresentedBoard(presentation?.board_permission_mode || 'teacher_only', active.membership.role, active.membership.can_edit_board)} classroomId={active.classroom.id} meetingId={active.classroom.meeting_code} /></Suspense></div></div>}
          {spotlightParticipant && <div className="relative rounded-2xl border border-cyan-800/60 bg-slate-950 p-3"><div className="mb-2 flex items-center justify-between"><span className="text-sm font-semibold">Spotlight · {spotlightParticipant.name || spotlightParticipant.identity}</span><button onClick={() => setSpotlightId(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">Return to presentation</button></div><button className="block w-full cursor-pointer" onClick={() => setSpotlightId(null)} title="Return to presentation"><VideoTile participant={spotlightParticipant} local={spotlightParticipant.identity === profile.id} active={activeSpeakers.has(spotlightParticipant.identity)} /></button></div>}
          {!presentationBoard && !spotlightParticipant && presentation?.mode === 'screen' && <div className="rounded-2xl border border-cyan-800/60 bg-slate-950 p-4"><div className="mb-3 flex items-center justify-between"><div className="text-sm font-bold text-cyan-100">{presenterName || 'Teacher'} is sharing a screen</div><button onClick={toggleExpandedWorkspace} aria-label={expandedStage ? 'Restore classroom layout' : 'Expand board across classroom'} title={expandedStage ? 'Restore classroom layout' : 'Expand board across classroom'} className="rounded-lg border border-slate-300 bg-slate-100 p-2 text-slate-900 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"><Maximize2 size={15}/></button></div>{presentingParticipant ? <VideoTile participant={presentingParticipant} local={presentingParticipant.identity === profile.id} active={activeSpeakers.has(presentingParticipant.identity)} source="screen" room={room} canAnnotate={canAnnotateScreen} annotations={annotations} onAnnotationsChange={commitAnnotations} /> : <div className="grid min-h-[45vh] place-items-center text-sm text-amber-200">The presenter disconnected. The last presentation state is saved.</div>}</div>}
          {!presentationBoard && !spotlightParticipant && (!presentation || presentation.mode === 'meeting') && (teacherParticipant ? <div className="relative overflow-hidden rounded-2xl border border-cyan-800/60 bg-slate-950 p-2"><div className="mb-2 flex items-center justify-between px-2"><span className="text-sm font-bold text-cyan-100">{teacherParticipant.identity === profile.id ? 'Your camera' : 'Teacher camera'}</span><span className="text-[10px] text-slate-400">{activeSpeakers.has(teacherParticipant.identity) ? 'Speaking now' : connection}</span></div><VideoTile participant={teacherParticipant} local={teacherParticipant.identity === profile.id} active={activeSpeakers.has(teacherParticipant.identity)} /></div> : <div className="grid min-h-[45vh] place-items-center rounded-2xl border border-dashed border-slate-700 bg-slate-950 text-center"><p className="text-sm text-slate-300">Waiting for the teacher to join media.</p></div>)}
        </div>
        {(isCodeWorkspace || codeWorkspaceVisited) && <div className={`${isCodeWorkspace ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl`} aria-hidden={!isCodeWorkspace}>{codeConflict && <p role="status" className="mb-2 shrink-0 text-xs text-amber-200">Shared code reloaded after a concurrent edit.</p>}<Suspense fallback={<div className="grid min-h-[45vh] flex-1 place-items-center rounded-xl bg-slate-950 text-sm text-slate-400"><Loader2 className="mr-2 inline animate-spin" size={16}/>Loading Coding Lab…</div>}><ClassroomCodePresentation userId={profile.id} displayName={profile.displayName} compactWorkspace classroomState={codeState} classroomEditable={presentation?.presenter_id === profile.id || canManageClassroomMember(active.membership) || active.membership.can_edit_code} classroomSettingsEditable={isTeacher} classroomId={active.classroom.id} onClassroomChange={saveSharedCode}/></Suspense></div>}
      </div>
      {(sidebarOpen || chatOpen) && !expandedStage && <aside style={{ gridTemplateRows: sidebarOpen && chatOpen ? 'minmax(0, .92fr) minmax(0, 1.08fr)' : 'minmax(0, 1fr)' }} className={`fixed inset-x-3 bottom-3 top-16 z-40 grid min-h-0 gap-3 rounded-2xl border border-slate-700 bg-slate-950/95 p-3 shadow-2xl backdrop-blur transition-all duration-200 motion-reduce:transition-none ${sidebarOpen && chatOpen ? 'grid-rows-[minmax(0,1fr)_minmax(0,1fr)]' : 'grid-rows-[minmax(0,1fr)]'} lg:static lg:z-auto lg:grid-rows-none lg:rounded-2xl lg:border-slate-800 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none`}>
        {sidebarOpen && <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 lg:flex-1"><header className="flex shrink-0 items-center justify-between border-b border-slate-800 px-3 py-2.5"><div><h2 className="text-sm font-bold">Class participants</h2><p className="text-[10px] text-slate-500">{participants.length} in this room</p></div><button onClick={() => setSidebarOpen(false)} aria-label="Collapse participant panel" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800"><X size={14}/></button></header><div className="min-h-0 flex-1 overflow-y-auto p-2.5">{teacherParticipant && <div className="mb-2"><div className="mb-1 text-[9px] font-bold uppercase tracking-wider text-cyan-300">Teacher · Pinned</div><button className="w-full text-left" onClick={() => setSpotlightId(teacherParticipant.identity)}><VideoTile participant={teacherParticipant} local={teacherParticipant.identity === profile.id} active={activeSpeakers.has(teacherParticipant.identity)} compact source="camera"/></button></div>}<div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">{visibleParticipants.filter((participant) => participant.identity !== teacherParticipant?.identity).map((participant) => <button key={participant.identity} onClick={() => setSpotlightId(participant.identity)} className="min-w-0 text-left"><VideoTile participant={participant} local={participant.identity === profile.id} active={activeSpeakers.has(participant.identity)} compact source="camera"/><span className="mt-1 block truncate text-[10px] text-slate-300">{details?.members.find((member) => member.user_id === participant.identity)?.hand_raised ? '✋ ' : ''}{participant.name || participant.identity}</span></button>)}</div>{orderedParticipants.length > participantPageSize && <p className="py-2 text-center text-[10px] text-slate-500">Showing first {participantPageSize} of {orderedParticipants.length} connected videos. All participants remain in the room.</p>}{!participants.length && <p className="py-4 text-center text-xs text-slate-500">No connected video participants.</p>}{isTeacher && <details className="mt-3 border-t border-slate-800 pt-2"><summary className="cursor-pointer text-[10px] font-semibold text-slate-400">Manage class roster</summary><div className="mt-2 space-y-1.5">{visibleMembers.map((member) => <div key={member.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-2 text-[10px]"><span className="min-w-0 truncate">{member.user_id === profile.id ? `${profile.displayName} (you)` : room?.remoteParticipants.get(member.user_id)?.name || member.user_id} · {member.hand_raised ? '✋ ' : ''}{member.role}</span>{isHost && member.user_id !== profile.id && <div className="flex gap-1"><button onClick={() => void changeMemberRole(member)} className="rounded-md bg-slate-800 px-2 py-1 text-cyan-200">Make {member.role === 'teacher' ? 'student' : 'teacher'}</button>{presentation?.mode === 'code' && member.role !== 'host' && <button onClick={() => void changeCodeAccess(member)} className="rounded-md bg-slate-800 px-2 py-1 text-violet-200">{member.can_edit_code ? 'Revoke code edit' : 'Allow code edit'}</button>}{presentation?.mode === 'smartboard' && presentation.board_permission_mode === 'collaborative' && member.role !== 'host' && <button onClick={() => void changeBoardAccess(member)} className="rounded-md bg-slate-800 px-2 py-1 text-violet-200">{member.can_edit_board ? 'Revoke board edit' : 'Allow board edit'}</button>}</div>}</div>)}{(details?.members.length || 0) > participantPageSize && <div className="flex items-center justify-center gap-3 pt-1"><button disabled={!participantPage} onClick={() => setParticipantPage((page) => page - 1)} className="rounded-md border border-slate-700 px-2 py-1 disabled:opacity-40">Previous</button><span className="text-slate-500">{participantPage + 1}/{Math.ceil((details?.members.length || 0) / participantPageSize)}</span><button disabled={(participantPage + 1) * participantPageSize >= (details?.members.length || 0)} onClick={() => setParticipantPage((page) => page + 1)} className="rounded-md border border-slate-700 px-2 py-1 disabled:opacity-40">Next</button></div>}</div></details>}</div></section>}
        {chatOpen && <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 lg:flex-1"><header className="flex shrink-0 items-center justify-between border-b border-slate-800 px-3 py-2.5"><div><h2 className="text-sm font-bold">Classroom chat</h2><p className="text-[10px] text-slate-500">{details?.members.length || 0} in this room</p></div><button onClick={() => setChatOpen(false)} aria-label="Close chat" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800"><X size={14}/></button></header><div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">{sortedMessages.length ? sortedMessages.map((message: ClassroomMessage) => { const ownMessage = message.user_id === profile.id; const sender = ownMessage ? profile.displayName : room?.remoteParticipants.get(message.user_id)?.name || message.display_name; const avatar = ownMessage ? profile.avatarUrl : ''; return <div key={message.id} className={`flex items-start gap-2 ${ownMessage ? 'flex-row-reverse' : ''}`}><div className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-800 text-[10px] font-bold text-cyan-200">{avatar ? <img src={avatar} alt="" className="h-full w-full object-cover"/> : sender.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div className={`max-w-[88%] rounded-xl px-3 py-2 ${ownMessage ? 'bg-cyan-950/60' : 'bg-slate-900'}`}><div className="flex items-center justify-between gap-3"><span className={`truncate text-[10px] font-semibold ${ownMessage ? 'text-cyan-200' : 'text-slate-200'}`}>{sender}</span><time className="shrink-0 text-[9px] text-slate-500">{new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-slate-200">{message.content}</p></div></div>; }) : <div className="grid h-full place-items-center text-center text-xs text-slate-500">Start the conversation with your class.</div>}</div><form onSubmit={(event) => void sendMessage(event)} className="flex shrink-0 gap-2 border-t border-slate-800 p-2.5"><input value={chatInput} onChange={(event) => setChatInput(event.target.value)} maxLength={2000} placeholder="Message everyone…" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white outline-none focus:border-cyan-500"/><button disabled={!chatInput.trim()} aria-label="Send message" className="rounded-lg bg-cyan-300 p-2.5 text-slate-950 disabled:opacity-40"><Send size={15}/></button></form></section>}
      </aside>}
    </div>    {showBoards && <div className="fixed inset-0 z-[90] grid place-items-center bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowBoards(false); }}><div role="dialog" aria-modal="true" aria-label="Choose a Smart Board" className="max-h-[80vh] w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-950"><header className="flex items-center justify-between border-b border-slate-800 p-4"><div><h2 className="font-bold">Choose a classroom Smart Board</h2><p className="mt-1 text-xs text-slate-400">Start a fresh board or continue from a saved board.</p></div><button onClick={() => setShowBoards(false)} aria-label="Close" className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"><X size={16} /></button></header><div className="max-h-[60vh] space-y-2 overflow-y-auto p-4"><button onClick={() => void createAndPresentBoard()} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 p-4 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? <Loader2 className="animate-spin" size={16} /> : <Plus size={17} />}{busy ? 'Creating classroom board…' : 'Create a new Smart Board'}</button>{boards.length > 0 && <div className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Your saved boards</div>}{boards.length ? boards.map((board) => <button key={board.id} onClick={() => void presentBoard(board)} disabled={busy} className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 text-left hover:border-cyan-700 disabled:opacity-50"><span className="min-w-0"><span className="block truncate text-sm font-semibold">{board.title}</span><span className="mt-1 block text-[11px] text-slate-500">Updated {new Date(board.updated_at).toLocaleString()}</span></span><Presentation className="shrink-0 text-cyan-300" size={17} /></button>) : <p className="py-2 text-center text-xs text-slate-500">No saved cloud boards yet.</p>}</div></div></div>}
    <div className="sr-only" aria-live="polite">{connection} · {participants.length} connected</div>
  </section>;
};

function formatRecordingDuration(milliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function ClassroomRecordingLibrary({ recordings, onRefresh, onPreview, onSave, onRename, onDelete }: { recordings: ClassroomRecording[]; onRefresh: () => void; onPreview: (recording: ClassroomRecording) => void; onSave: (recording: ClassroomRecording) => void; onRename: (recording: ClassroomRecording) => void; onDelete: (recording: ClassroomRecording) => void }) {
  return <section className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="flex items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-bold"><HardDrive size={15} className="text-cyan-300" />Local classroom recordings</h2><p className="mt-1 text-[10px] text-slate-500">Private to this browser profile. Exports do not delete the local recovery copy.</p></div><button onClick={onRefresh} className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[10px] text-slate-300">Refresh library</button></div>
    {!recordings.length ? <p className="mt-3 rounded-lg bg-slate-900 px-3 py-4 text-center text-xs text-slate-500">No local recordings yet.</p> : <div className="mt-3 space-y-2">{recordings.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="min-w-0"><div className="truncate text-xs font-semibold text-white">{item.classroomTitle}</div><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400"><span>{new Date(item.startedAt).toLocaleString()}</span><span>{formatRecordingDuration(item.durationMs)}</span><span>{item.width && item.height ? `${item.width}×${item.height}` : 'Screen capture'}</span><span>{(item.bytes / 1024 / 1024).toFixed(1)} MB</span><span>{item.mimeType || 'Browser codec'}</span><span className={item.status === 'interrupted' ? 'text-amber-300' : item.status === 'recording' ? 'text-rose-300' : 'text-emerald-300'}>{item.status === 'interrupted' ? 'Recovered after reload' : item.status}</span></div></div><div className="flex shrink-0 items-center gap-1"><button onClick={() => onPreview(item)} disabled={!item.chunkCount} title="Preview" className="rounded-lg border border-slate-700 p-2 text-slate-300 disabled:opacity-40"><Play size={13}/></button><button onClick={() => onSave(item)} disabled={!item.chunkCount || item.status === 'recording' || item.status === 'paused'} title="Save a copy to your device" className="rounded-lg border border-cyan-700/50 p-2 text-cyan-200 disabled:opacity-40"><Download size={13}/></button><button onClick={() => onRename(item)} title="Rename recording" className="rounded-lg border border-slate-700 p-2 text-slate-300"><Pencil size={13}/></button><button onClick={() => onDelete(item)} disabled={item.status === 'recording' || item.status === 'paused'} title="Delete recording from this browser" className="rounded-lg border border-rose-900/60 p-2 text-rose-200 disabled:opacity-40"><Trash2 size={13}/></button></div></article>)}</div>}
  </section>;
}

function RecoveredRecordingNotice({ recordings, onSave, onDelete }: { recordings: ClassroomRecording[]; onSave: (recording: ClassroomRecording) => void; onDelete: (recording: ClassroomRecording) => void }) {
  const recovered = recordings.filter((item) => item.status === 'interrupted' && item.chunkCount > 0);
  if (!recovered.length) return null;
  return <section role="status" className="rounded-xl border border-amber-500/30 bg-amber-950/25 p-4"><h2 className="text-sm font-bold text-amber-100">An unfinished classroom recording was found.</h2><p className="mt-1 text-xs text-amber-100/70">The last saved chunks are recoverable. The final media segment may be incomplete because the browser ended unexpectedly.</p><div className="mt-3 space-y-2">{recovered.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 p-2"><span className="text-xs text-white">{item.classroomTitle} · {formatRecordingDuration(item.durationMs)} · {(item.bytes / 1024 / 1024).toFixed(1)} MB</span><span className="flex gap-2"><button onClick={() => onSave(item)} className="rounded-md bg-amber-300 px-3 py-1.5 text-[10px] font-bold text-slate-950">Recover and save</button><button onClick={() => onDelete(item)} className="rounded-md border border-rose-700 px-3 py-1.5 text-[10px] text-rose-200">Delete</button></span></div>)}</div></section>;
}

function RecordingDecision({ recording, busy, onSave, onKeep }: { recording: ClassroomRecording; busy: boolean; onSave: () => void; onKeep: () => void }) {
  return <div className="fixed inset-0 z-[120] grid place-items-center bg-black/75 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="recording-decision-title" className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-2xl"><div className="flex items-start gap-3"><div className="rounded-xl bg-amber-400/10 p-2 text-amber-300"><AlertTriangle size={20}/></div><div><h2 id="recording-decision-title" className="text-base font-bold text-white">Your classroom recording is ready!</h2><p className="mt-1 text-sm text-slate-300">{recording.classroomTitle} · {formatRecordingDuration(recording.durationMs)} · {recording.width && recording.height ? `${recording.width}×${recording.height}` : 'Screen capture'} · {(recording.bytes / 1024 / 1024).toFixed(1)} MB</p><p className="mt-2 text-xs leading-5 text-slate-400">Would you like to save the complete recording to your device?</p></div></div><div className="mt-5 flex flex-wrap justify-end gap-2"><button disabled={busy} onClick={onKeep} className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-200">NO — Discard recording</button><button disabled={busy || !recording.chunkCount} onClick={onSave} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin"/> : <Download size={14}/>}YES — Save to my device</button></div></section></div>;
}

function RecordingPreview({ url, onClose }: { url: string; onClose: () => void }) {
  return <div className="fixed inset-0 z-[110] grid place-items-center bg-black/80 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label="Classroom recording preview" className="w-full max-w-5xl rounded-2xl border border-slate-700 bg-slate-950 p-3"><div className="mb-2 flex items-center justify-between px-1"><h2 className="text-sm font-bold text-white">Local recording preview</h2><button onClick={onClose} aria-label="Close preview" className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><X size={16}/></button></div><video src={url} controls playsInline className="max-h-[78vh] w-full rounded-xl bg-black" /></section></div>;
}
