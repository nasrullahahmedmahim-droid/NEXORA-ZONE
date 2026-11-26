import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, CameraOff, Code2, Copy, Download, HardDrive, Hand, Loader2, Maximize2, MessageCircle, Mic, MicOff, MonitorUp, Pause, Pencil, Play, Plus, Presentation, Send, Square, Trash2, Users, Video, X } from 'lucide-react';
import { LocalParticipant, Participant, Room, RoomEvent, Track, VideoQuality } from 'livekit-client';
import type { UserProfile } from '../../types';
import { canEditPresentedBoard, classroomService, DEFAULT_CLASSROOM_CODE, type ClassroomBoardPermissionMode, type ClassroomCodeState, type ClassroomDetails, type ClassroomMember, type ClassroomMessage, type ClassroomRecord, type ScreenAnnotation } from '../../services/classroom';
import { whiteboardService, type WhiteboardRecord } from '../../services/whiteboards';
import { containedMediaRect, normalizedMediaPoint, shouldApplyAnnotationSnapshot } from '../../services/screenAnnotationGeometry';
import { codingExecutionService, type CodingLanguage } from '../../services/codingExecution';
import { ClassroomRecordingEngine, deleteClassroomRecording, listClassroomRecordings, markInterruptedClassroomRecordings, readRecordingBlob, renameClassroomRecording, saveRecordingToDevice, type ClassroomRecording } from '../../services/classroomRecording';

const EmbeddedMeetWorkspace = lazy(() => import('../meet/MeetWorkspace').then((module) => ({ default: module.MeetWorkspace })));
const ClassroomCodePresentation = lazy(() => import('../coding/CodingLab').then((module) => ({ default: module.ClassroomCodePresentation })));
type Props = { profile: UserProfile; theme: 'dark' | 'light'; onSignIn: () => void };
type ActiveRoom = { classroom: ClassroomRecord; membership: ClassroomMember };

function apiMessage(error: unknown) { return error instanceof Error ? error.message : 'Classroom request failed.'; }
function canManageClassroomMember(member: ClassroomMember | null | undefined) { return member?.role === 'host' || member?.role === 'teacher'; }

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

export const LiveClassroom: React.FC<Props> = ({ profile, theme, onSignIn }) => {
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
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [expandedStage, setExpandedStage] = useState(false);
  const [participantPage, setParticipantPage] = useState(0);
  const [boards, setBoards] = useState<WhiteboardRecord[]>([]);
  const [showBoards, setShowBoards] = useState(false);
  const [rememberedBoard, setRememberedBoard] = useState<{ classroomId: string; boardId: string; shareToken: string } | null>(null);
  const [presenterName, setPresenterName] = useState('');
  const [activeSpeakers, setActiveSpeakers] = useState<Set<string>>(new Set());
  const [annotations, setAnnotations] = useState<ScreenAnnotation[]>([]);
  const annotationVersionRef = useRef(0);
  const presentationVersionRef = useRef(-1);
  const annotationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const presentationRef = useRef<ClassroomDetails['presentation']>(null);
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
    annotationVersionRef.current = 0; presentationVersionRef.current = -1;
    annotationQueueRef.current = Promise.resolve(); presentationRef.current = null; setAnnotations([]); codeVersionRef.current = 0; codeQueueRef.current = Promise.resolve(); setCodeConflict(false); setSpotlightId(null); setParticipantPage(0);
  }, [active?.classroom.id]);
  useEffect(() => {
    const classroomId = active?.classroom.id;
    if (!classroomId) { setRememberedBoard(null); return; }
    try {
      const stored = JSON.parse(sessionStorage.getItem(`nexora_classroom_board:${classroomId}`) || 'null');
      setRememberedBoard(stored?.boardId && stored?.shareToken ? { classroomId, boardId: stored.boardId, shareToken: stored.shareToken } : null);
    } catch { setRememberedBoard(null); }
  }, [active?.classroom.id]);
  useEffect(() => {
    const presentation = details?.presentation;
    if (!active || presentation?.mode !== 'smartboard' || !presentation.board_id || !presentation.share_token) return;
    const remembered = { classroomId: active.classroom.id, boardId: presentation.board_id, shareToken: presentation.share_token };
    setRememberedBoard(remembered);
    try { sessionStorage.setItem(`nexora_classroom_board:${active.classroom.id}`, JSON.stringify({ boardId: remembered.boardId, shareToken: remembered.shareToken })); } catch { /* The mounted board still preserves this session if storage is unavailable. */ }
  }, [active?.classroom.id, details?.presentation?.mode, details?.presentation?.board_id, details?.presentation?.share_token]);
  const [roomRevision, setRoomRevision] = useState(0);
  const [now, setNow] = useState(Date.now());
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
      if (previous?.mode === 'smartboard' && previous.board_id && previous.share_token) await classroomService.present(roomId, 'smartboard', previous.board_id, previous.share_token);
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
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    const presentation = details?.presentation;
    const url = new URL(window.location.href);
    if (presentation?.mode === 'smartboard' && presentation.board_id && presentation.share_token) {
      url.searchParams.set('meetBoard', presentation.board_id);
      url.searchParams.set('meetShare', presentation.share_token);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } else if (url.searchParams.has('meetBoard') && !url.searchParams.has('smartBoard')) {
      url.searchParams.delete('meetBoard'); url.searchParams.delete('meetShare');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [details?.presentation?.mode, details?.presentation?.board_id, details?.presentation?.share_token]);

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
    if (!active || !room || (!canManageClassroomMember(active.membership) && !active.membership.can_edit_code)) return;
    setCodeConflict(false);
    codeQueueRef.current = codeQueueRef.current.then(async () => {
      try {
        const saved = await classroomService.saveCode(active.classroom.id, next, codeVersionRef.current);
        codeVersionRef.current = saved.version;
        const payload = new TextEncoder().encode(JSON.stringify({ code: saved.code, version: saved.version }));
        await room.localParticipant.publishData(payload, { reliable: true, topic: 'nexora-classroom-code' });
        setDetails((current) => current?.presentation ? { ...current, presentation: { ...current.presentation, code_state: saved.code, code_version: saved.version } } : current);
      } catch (cause) {
        setCodeConflict(true); setError(apiMessage(cause));
        await refreshDetails().catch(() => undefined);
      }
    });
  };
  const runSharedCode = async (input: ClassroomCodeState) => {
    if (!active || (!canManageClassroomMember(active.membership) && !active.membership.can_edit_code)) return;
    saveSharedCode({ ...input, status: 'RUNNING' });
    try {
      const result = await codingExecutionService.execute({ language: input.language, source: input.source, stdin: input.stdin, timeoutMs: 20_000 });
      saveSharedCode({ ...input, stdout: result.stdout, stderr: result.stderr, status: result.status, diagnostics: result.diagnostics });
    } catch (cause) {
      saveSharedCode({ ...input, stdout: '', stderr: '', status: 'RUNTIME_ERROR', diagnostics: apiMessage(cause) });
    }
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
      await setPresentationMode('smartboard', rememberedBoard.boardId, rememberedBoard.shareToken);
      return;
    }
    await openBoardPicker();
  };
  const presentBoard = async (board: WhiteboardRecord) => {
    if (!active) return;
    setBusy(true); setError('');
    try {
      if (board.share_enabled && board.share_can_edit) {
        throw new Error('This board already has an edit-share link. Choose a different board or change its sharing to read-only in Smart Board first; existing collaborators were not changed.');
      }
      const shareToken = await whiteboardService.setSharing(board.id, true, false);
      if (!shareToken) throw new Error('NEXORA could not create a read-only board invitation.');
      await setPresentationMode('smartboard', board.id, shareToken); setShowBoards(false);
    } catch (cause) { setError(apiMessage(cause)); }
    finally { setBusy(false); }
  };
  const createAndPresentBoard = async () => {
    if (!active || busy) return;
    setBusy(true); setError('');
    try {
      const board = await whiteboardService.createBoard(`${active.classroom.title || 'Classroom'} board`);
      const shareToken = await whiteboardService.setSharing(board.id, true, false);
      if (!shareToken) throw new Error('NEXORA could not create a read-only board invitation.');
      await setPresentationMode('smartboard', board.id, shareToken);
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
    try { await navigator.clipboard.writeText(url.toString()); }
    catch { setError('The invitation link is ready in the address bar but clipboard access was blocked.'); }
  };
  const participants = useMemo(() => room ? [room.localParticipant, ...room.remoteParticipants.values()] : [], [room, details?.members.length, roomRevision]);
  const sortedMessages = details?.chat || [];
  const presentation = details?.presentation;
  const orderedParticipants = useMemo(() => [...participants].sort((a, b) => Number(b.identity === presentation?.presenter_id) - Number(a.identity === presentation?.presenter_id)), [participants, presentation?.presenter_id]);
  const participantPageSize = 8;
  const visibleParticipants = orderedParticipants.slice(participantPage * participantPageSize, (participantPage + 1) * participantPageSize);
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
  const presentationBoard = presentation?.mode === 'smartboard' && Boolean(presentation.board_id && presentation.share_token);
  const boardForClass = presentationBoard && presentation?.board_id && presentation.share_token
    ? { classroomId: active.classroom.id, boardId: presentation.board_id, shareToken: presentation.share_token }
    : rememberedBoard?.classroomId === active.classroom.id ? rememberedBoard : null;
  const presentingParticipant = presentation?.presenter_id ? participants.find((participant) => participant.identity === presentation.presenter_id) : undefined;
  const teacherId = details?.members.find((member) => member.role === 'host')?.user_id || details?.members.find((member) => member.role === 'teacher')?.user_id || presentation?.presenter_id;
  const teacherParticipant = participants.find((participant) => participant.identity === teacherId) || presentingParticipant;
  const codeState = presentation?.code_state || DEFAULT_CLASSROOM_CODE;
  const isTeacher = canManageClassroomMember(active.membership);
  return <section className="mx-auto max-w-[1500px] space-y-4 text-white">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3"><div className="min-w-0"><div className="flex items-center gap-2 text-xs text-cyan-300"><span className={`h-2 w-2 rounded-full ${connection === 'connected' ? 'bg-emerald-400' : connection === 'reconnecting' ? 'bg-amber-400' : 'bg-rose-400'}`} />{connection === 'connected' ? 'Live' : connection === 'reconnecting' ? 'Reconnecting' : connection === 'connecting' ? 'Connecting' : 'Media unavailable'}<span className="text-slate-500">· {Math.floor(Math.max(0, now - Date.parse(active.classroom.created_at)) / 60000)} min</span></div><h1 className="mt-1 truncate text-lg font-bold">{active.classroom.title}</h1></div><div className="flex items-center gap-2">{isHost && <button onClick={() => void toggleRoomLock()} title={details?.classroom.is_locked ? 'Unlock room' : 'Lock room to new students'} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">{details?.classroom.is_locked ? 'Unlock' : 'Lock'}</button>}<span className="rounded-lg border border-slate-700 px-3 py-2 font-mono text-xs tracking-widest">{active.classroom.meeting_code}</span><button onClick={() => void copyInvite()} title="Copy invitation link" className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"><Copy size={16} /></button><button onClick={() => void closeRoom(isHost)} disabled={busy} className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/50">{recordingEngineRef.current ? 'Stop & leave' : isHost ? 'End for everyone' : 'Leave'}</button></div></header>
    {error && <p role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/30 px-4 py-3 text-sm text-amber-100"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss" className="shrink-0"><X size={15} /></button></p>}
    {mediaMessage && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">{mediaMessage} The meeting code, invitation, chat, and room information remain available.</p>}
    {remoteRecording && !isTeacher && <p role="status" className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-xs text-rose-100"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />The teacher is recording this classroom locally on their device.</p>}
    {isTeacher && <section className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-bold"><HardDrive size={16} className="text-cyan-300" />Classroom recording <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[9px] font-semibold text-slate-300">LOCAL ONLY</span></h2><p className="mt-1 text-[11px] text-slate-400">Records the selected screen and each subscribed LiveKit student microphone track. Teacher microphone is an explicit opt-in. Nothing is uploaded.</p>{recordingEngineRef.current && <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-400"><span>{recordingEngineRef.current.mimeType || 'Browser codec'} · {recordingEngineRef.current.videoSize.width}×{recordingEngineRef.current.videoSize.height}</span><span>{recordingEngineRef.current.remoteSourceCount} remote mic source{recordingEngineRef.current.remoteSourceCount === 1 ? '' : 's'}</span><span>Teacher mic {includeTeacherMic ? 'enabled by your choice' : 'off'}</span><span className="flex items-center gap-1">Mixer <span className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800"><span className="block h-full bg-cyan-300 transition-[width]" style={{ width: `${Math.round(recordingEngineRef.current.audioLevel * 100)}%` }} /></span></span></div>}</div><div className="flex flex-wrap items-center gap-2">{!recordingEngineRef.current ? <button disabled={!room || recordingWorking} onClick={() => void startClassroomRecording()} className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{recordingWorking ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}Start recording</button> : <><span className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 font-mono text-xs text-rose-100"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />REC {formatRecordingDuration(recordingEngineRef.current.durationMs)} · {recordingEngineRef.current.sourceCount} audio source{recordingEngineRef.current.sourceCount === 1 ? '' : 's'}</span><button onClick={() => recordingEngineRef.current?.isPaused ? recordingEngineRef.current.resume() : recordingEngineRef.current?.pause()} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs">{recordingEngineRef.current.isPaused ? <Play size={13} /> : <Pause size={13} />}{recordingEngineRef.current.isPaused ? 'Resume' : 'Pause'}</button><button onClick={() => void finishClassroomRecording()} disabled={recordingWorking} className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-3 py-2 text-xs text-rose-100"><Square size={12} />Stop</button></>}</div></div>{!recordingEngineRef.current && <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-800 pt-3"><label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={includeTeacherMic} onChange={(event) => setIncludeTeacherMic(event.target.checked)} className="accent-cyan-400" />Include teacher microphone (permission asked only after Start)</label><label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={includeDisplayAudio} onChange={(event) => setIncludeDisplayAudio(event.target.checked)} className="accent-cyan-400" />Include selected screen/tab audio</label><span className="text-[10px] text-slate-500">Display audio may duplicate call audio; it is off by default. Participants see a recording notice.</span></div>}{recordOnStart && !recording && <p className="mt-3 rounded-lg bg-cyan-950/30 p-2 text-[11px] text-cyan-100">You enabled recording for this classroom. Start recording above when ready; it remains off until you click Start.</p>}</section>}
    {recordingPreview && <RecordingPreview url={recordingPreview.url} onClose={() => { URL.revokeObjectURL(recordingPreview.url); setRecordingPreview(null); }} />}
    {recordingChoice && <RecordingDecision recording={recordingChoice} busy={recordingWorking} onSave={() => void saveRecordingChoice()} onKeep={() => void keepRecordingLocal()} />}
    <div className={`grid items-start gap-4 ${sidebarOpen ? 'xl:grid-cols-[minmax(0,1fr)_minmax(260px,0.85fr)_minmax(220px,0.7fr)]' : 'xl:grid-cols-[minmax(0,1fr)_340px]'}`}>
      <div className={`min-w-0 space-y-3 ${expandedStage ? 'xl:col-span-full' : ''}`}>
        {boardForClass && <div className={presentationBoard && !spotlightParticipant ? 'relative rounded-2xl border border-cyan-800/60 bg-slate-950 p-3' : 'hidden'} aria-hidden={!presentationBoard || Boolean(spotlightParticipant)}><div className="mb-2 flex items-center justify-between gap-3 px-1"><div><div className="text-sm font-bold text-cyan-100">{isTeacher ? 'Presenting Smart Board' : 'Teacher is presenting the Smart Board'}</div><div className="mt-1 text-xs text-slate-400">Classroom media · {connection}</div></div>{presentationBoard && <div className="flex gap-2"><button onClick={() => setExpandedStage((value) => !value)} aria-label={expandedStage ? 'Restore layout' : 'Expand presentation'} className="rounded-lg border border-slate-700 p-2 text-slate-300"><Maximize2 size={15}/></button>{isHost && <button onClick={() => void setPresentationMode('meeting').catch((cause) => setError(apiMessage(cause)))} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">Stop presenting</button>}</div>}</div>{presentationBoard && isHost && <label className="mb-2 flex items-center gap-2 px-1 text-xs text-slate-400">Board access<select aria-label="Board access mode" value={presentation?.board_permission_mode || 'teacher_only'} onChange={(event) => void setBoardPermissionMode(event.target.value as ClassroomBoardPermissionMode)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"><option value="teacher_only">Teacher only</option><option value="view_only">View only</option><option value="collaborative">Collaborative</option></select></label>}{presentationBoard && isHost && presentation?.board_permission_mode === 'collaborative' && <p className="mb-2 px-1 text-xs text-slate-400">Grant editing to individual participants below.</p>}<Suspense fallback={<div className="grid min-h-[50vh] place-items-center text-sm text-slate-400"><Loader2 className="mr-2 inline animate-spin" size={16} />Opening the shared board…</div>}><EmbeddedMeetWorkspace key={active.classroom.id} profile={profile} theme={theme} onSignIn={onSignIn} classroomBoardId={boardForClass.boardId} classroomShareToken={boardForClass.shareToken} classroomCanEdit={canEditPresentedBoard(presentation?.board_permission_mode || 'teacher_only', active.membership.role, active.membership.can_edit_board)} classroomId={active.classroom.id} meetingId={active.classroom.meeting_code} /></Suspense></div>}
        {spotlightParticipant ? <div className="relative rounded-2xl border border-cyan-800/60 bg-slate-950 p-3"><div className="mb-2 flex items-center justify-between"><span className="text-sm font-semibold">Your local spotlight · {spotlightParticipant.name || spotlightParticipant.identity}</span><button onClick={() => setSpotlightId(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">Return to presentation</button></div><button className="block w-full cursor-pointer" onClick={() => setSpotlightId(null)} title="Return to presentation"><VideoTile participant={spotlightParticipant} local={spotlightParticipant.identity === profile.id} active={activeSpeakers.has(spotlightParticipant.identity)} /></button></div>
          : presentationBoard ? null
          : presentation?.mode === 'code' ? <div className="space-y-2"><div className="flex justify-end"><button onClick={() => setExpandedStage((value) => !value)} aria-label={expandedStage ? 'Restore layout' : 'Expand presentation'} className="rounded-lg border border-slate-700 p-2 text-slate-300"><Maximize2 size={15}/></button></div>{codeConflict && <p role="status" className="text-xs text-amber-200">Shared code reloaded after a concurrent edit.</p>}<Suspense fallback={<div className="grid min-h-[45vh] place-items-center rounded-xl bg-slate-950 text-sm text-slate-400"><Loader2 className="mr-2 inline animate-spin" size={16}/>Loading existing code environment…</div>}><ClassroomCodePresentation state={codeState} editable={presentation.presenter_id === profile.id || active.membership.can_edit_code} onChange={saveSharedCode} onRun={runSharedCode}/></Suspense></div>
          : presentation?.mode === 'screen' ? <div className="rounded-2xl border border-cyan-800/60 bg-slate-950 p-4"><div className="mb-3 flex items-center justify-between"><div className="text-sm font-bold text-cyan-100">{presenterName || 'Teacher'} is sharing a screen</div><button onClick={() => setExpandedStage((value) => !value)} aria-label={expandedStage ? 'Restore layout' : 'Expand presentation'} className="rounded-lg border border-slate-700 p-2 text-slate-300"><Maximize2 size={15}/></button></div>{presentingParticipant ? <VideoTile participant={presentingParticipant} local={presentingParticipant.identity === profile.id} active={activeSpeakers.has(presentingParticipant.identity)} source="screen" room={room} canAnnotate={canAnnotateScreen} annotations={annotations} onAnnotationsChange={commitAnnotations} /> : <div className="grid min-h-[45vh] place-items-center text-sm text-amber-200">The presenter disconnected. The last presentation state is saved.</div>}</div>
          : <div className="space-y-3">{teacherParticipant ? <div className="relative overflow-hidden rounded-2xl border border-cyan-800/60 bg-slate-950 p-2"><div className="mb-2 flex items-center justify-between px-2"><div><div className="text-sm font-bold text-cyan-100">{teacherParticipant.identity === profile.id ? 'Your camera' : 'Teacher camera'}</div><div className="text-[10px] text-slate-400">{activeSpeakers.has(teacherParticipant.identity) ? 'Speaking now' : connection === 'connected' ? 'Live classroom' : connection}</div></div><span className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-200">{teacherParticipant.identity === profile.id ? 'HOST' : 'TEACHER'}</span></div><VideoTile participant={teacherParticipant} local={teacherParticipant.identity === profile.id} active={activeSpeakers.has(teacherParticipant.identity)} /></div> : <div className="grid min-h-[55vh] place-items-center rounded-2xl border border-dashed border-slate-700 bg-slate-950 text-center"><div><Video className="mx-auto text-slate-600" size={32}/><p className="mt-3 text-sm text-slate-300">Waiting for the teacher to join media.</p><p className="mt-1 text-xs text-slate-500">The classroom remains connected; camera and microphone can be enabled independently.</p></div></div>}</div>}
        <div className="sticky bottom-2 z-30 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-slate-700/90 bg-slate-950/95 p-3 shadow-2xl backdrop-blur">
          {isTeacher && <><button onClick={() => void setPresentationMode('meeting').catch((cause) => setError(apiMessage(cause)))} aria-pressed={!presentation || presentation.mode === 'meeting'} className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200">Meeting</button><button onClick={() => void openOrResumeBoard().catch((cause) => setError(apiMessage(cause)))} disabled={busy} aria-pressed={presentation?.mode === 'smartboard'} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-3 py-2 text-xs font-bold text-slate-950"><Presentation size={15}/>SMART BOARD</button><button onClick={() => void setPresentationMode('code').catch((cause) => setError(apiMessage(cause)))} aria-pressed={presentation?.mode === 'code'} className="inline-flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-950/50 px-3 py-2 text-xs font-bold text-violet-100"><Code2 size={15}/>CODE ENVIRONMENT</button></>}
          {presentation?.mode !== 'meeting' && <button onClick={() => setSidebarOpen((value) => !value)} aria-expanded={sidebarOpen} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-200">{sidebarOpen ? 'Hide participants' : 'Show participants'}</button>}
          <button onClick={() => void toggleMic()} disabled={!room} aria-pressed={micOn} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ${micOn ? 'bg-slate-800 text-white' : 'bg-rose-500/15 text-rose-200'}`}>{micOn ? <Mic size={17} /> : <MicOff size={17} />}{micOn ? 'Mute' : 'Unmute'}</button>
          <button onClick={() => void toggleCamera()} disabled={!room} aria-pressed={cameraOn} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ${cameraOn ? 'bg-slate-800 text-white' : 'bg-slate-800 text-slate-300'}`}>{cameraOn ? <Camera size={17} /> : <CameraOff size={17} />}{cameraOn ? 'Camera on' : 'Camera off'}</button>
          {canShareScreen && <button onClick={() => void toggleScreen()} disabled={!room} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ${screenOn ? 'bg-cyan-300 text-slate-950' : 'bg-slate-800 text-white'}`}><MonitorUp size={17} />{screenOn ? 'Stop share' : 'Share screen'}</button>}
          <button onClick={() => void toggleHand()} aria-pressed={handRaised} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ${handRaised ? 'bg-amber-300 text-slate-950' : 'bg-slate-800 text-white'}`}><Hand size={17} />{handRaised ? 'Lower hand' : 'Raise hand'}</button>
          <button onClick={() => setParticipantsOpen((value) => !value)} className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-3 text-sm font-semibold text-white"><Users size={17} />{details?.members.length || 0}</button>
          <button onClick={() => setChatOpen((value) => !value)} className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-3 text-sm font-semibold text-white"><MessageCircle size={17} />Chat</button>
        </div>
        <RecoveredRecordingNotice recordings={recordingList} onSave={(item) => setRecordingChoice(item)} onDelete={(item) => void discardClassroomRecording(item)} />
        <ClassroomRecordingLibrary recordings={recordingList} onRefresh={() => void refreshRecordingList()} onPreview={(item) => void previewClassroomRecording(item)} onSave={(item) => setRecordingChoice(item)} onRename={(item) => void renameRecording(item)} onDelete={(item) => void discardClassroomRecording(item)} />
        {participantsOpen && <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><h2 className="mb-3 text-sm font-bold">Participants · {details?.members.length || 0}</h2><div className="space-y-2">{visibleMembers.map((member) => <div key={member.user_id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-900 px-3 py-2 text-xs"><span className="truncate">{member.user_id === profile.id ? `${profile.displayName} (you)` : room?.remoteParticipants.get(member.user_id)?.name || member.user_id}</span><span className="ml-2 shrink-0 text-slate-400">{member.hand_raised ? '✋ ' : ''}{member.role}</span>{isHost && member.user_id !== profile.id && <div className="flex gap-1"><button onClick={() => void changeMemberRole(member)} className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-cyan-200">Make {member.role === 'teacher' ? 'student' : 'teacher'}</button>{presentation?.mode === 'code' && member.role !== 'host' && <button onClick={() => void changeCodeAccess(member)} className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-violet-200">{member.can_edit_code ? 'Revoke code edit' : 'Allow code edit'}</button>}{presentation?.mode === 'smartboard' && presentation.board_permission_mode === 'collaborative' && member.role !== 'host' && <button onClick={() => void changeBoardAccess(member)} className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-violet-200">{member.can_edit_board ? 'Revoke board edit' : 'Allow board edit'}</button>}</div>}</div>)}</div>{(details?.members.length || 0) > participantPageSize && <div className="mt-3 flex items-center justify-center gap-3"><button disabled={!participantPage} onClick={() => setParticipantPage((page) => page - 1)} className="rounded-md border border-slate-700 px-2 py-1 text-xs disabled:opacity-40">Previous</button><span className="text-[10px] text-slate-500">{participantPage + 1}/{Math.ceil((details?.members.length || 0) / participantPageSize)}</span><button disabled={(participantPage + 1) * participantPageSize >= (details?.members.length || 0)} onClick={() => setParticipantPage((page) => page + 1)} className="rounded-md border border-slate-700 px-2 py-1 text-xs disabled:opacity-40">Next</button></div>}</div>}
      </div>
      {sidebarOpen && <aside className="flex max-h-[78vh] min-h-[320px] flex-col gap-3 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-3"><header className="flex items-center justify-between"><div><h2 className="text-sm font-bold">Class participants</h2><p className="text-[10px] text-slate-500">{participants.length} in this room</p></div><button onClick={() => setSidebarOpen(false)} aria-label="Collapse participant sidebar" className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"><X size={14}/></button></header>{presentingParticipant && <div><div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300">Teacher · {activeSpeakers.has(presentingParticipant.identity) ? 'Speaking' : 'Pinned'}</div><button className="w-full text-left" onClick={() => setSpotlightId(presentingParticipant.identity)}><VideoTile participant={presentingParticipant} local={presentingParticipant.identity === profile.id} active={activeSpeakers.has(presentingParticipant.identity)} compact source="camera"/></button></div>}<div className="min-h-0 flex-1 overflow-y-auto"><div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Students</div><div className="grid grid-cols-2 gap-2">{visibleParticipants.filter((participant) => participant.identity !== presentation?.presenter_id).map((participant) => <button key={participant.identity} onClick={() => setSpotlightId(participant.identity)} className="min-w-0 text-left"><VideoTile participant={participant} local={participant.identity === profile.id} active={activeSpeakers.has(participant.identity)} compact source="camera"/><span className="mt-1 block truncate text-[10px] text-slate-300">{details?.members.find((member) => member.user_id === participant.identity)?.hand_raised ? '✋ ' : ''}{participant.name || participant.identity}</span></button>)}</div>{!participants.length && <p className="py-4 text-center text-xs text-slate-500">No connected video participants.</p>}</div><footer className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2"><button disabled={!participantPage} onClick={() => setParticipantPage((page) => page - 1)} className="rounded-md border border-slate-700 px-2 py-1 text-[10px] disabled:opacity-40">Previous</button><span className="text-[10px] text-slate-500">Page {participantPage + 1} · {Math.ceil(participants.length / participantPageSize)}</span><button disabled={(participantPage + 1) * participantPageSize >= participants.length} onClick={() => setParticipantPage((page) => page + 1)} className="rounded-md border border-slate-700 px-2 py-1 text-[10px] disabled:opacity-40">Next</button></footer></aside>}
      {chatOpen && <aside className="flex max-h-[78vh] min-h-[320px] flex-col rounded-2xl border border-slate-800 bg-slate-950"><header className="flex items-center justify-between border-b border-slate-800 px-4 py-3"><div><h2 className="text-sm font-bold">Classroom chat</h2><p className="mt-0.5 text-[11px] text-slate-500">Messages are saved for room recovery</p></div><button onClick={() => setChatOpen(false)} aria-label="Close chat" className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"><X size={15} /></button></header><div className="flex-1 space-y-3 overflow-y-auto p-3">{sortedMessages.length ? sortedMessages.map((message: ClassroomMessage) => <div key={message.id} className="rounded-xl bg-slate-900 p-3"><div className="flex justify-between gap-2"><span className="truncate text-xs font-semibold text-cyan-200">{message.display_name}</span><time className="shrink-0 text-[10px] text-slate-500">{new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-slate-200">{message.content}</p></div>) : <div className="grid h-full place-items-center text-center text-xs text-slate-500">Start the conversation with your class.</div>}</div><form onSubmit={(event) => void sendMessage(event)} className="flex gap-2 border-t border-slate-800 p-3"><input value={chatInput} onChange={(event) => setChatInput(event.target.value)} maxLength={2000} placeholder="Message everyone…" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white outline-none focus:border-cyan-500"/><button disabled={!chatInput.trim()} aria-label="Send message" className="rounded-lg bg-cyan-300 p-2.5 text-slate-950 disabled:opacity-40"><Send size={16} /></button></form></aside>}
    </div>
    {showBoards && <div className="fixed inset-0 z-[90] grid place-items-center bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowBoards(false); }}><div role="dialog" aria-modal="true" aria-label="Choose a Smart Board" className="max-h-[80vh] w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-950"><header className="flex items-center justify-between border-b border-slate-800 p-4"><div><h2 className="font-bold">Choose a classroom Smart Board</h2><p className="mt-1 text-xs text-slate-400">Start a fresh board or continue from a saved board.</p></div><button onClick={() => setShowBoards(false)} aria-label="Close" className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"><X size={16} /></button></header><div className="max-h-[60vh] space-y-2 overflow-y-auto p-4"><button onClick={() => void createAndPresentBoard()} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 p-4 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? <Loader2 className="animate-spin" size={16} /> : <Plus size={17} />}{busy ? 'Creating classroom board…' : 'Create a new Smart Board'}</button>{boards.length > 0 && <div className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Your saved boards</div>}{boards.length ? boards.map((board) => <button key={board.id} onClick={() => void presentBoard(board)} disabled={busy} className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 text-left hover:border-cyan-700 disabled:opacity-50"><span className="min-w-0"><span className="block truncate text-sm font-semibold">{board.title}</span><span className="mt-1 block text-[11px] text-slate-500">Updated {new Date(board.updated_at).toLocaleString()}</span></span><Presentation className="shrink-0 text-cyan-300" size={17} /></button>) : <p className="py-2 text-center text-xs text-slate-500">No saved cloud boards yet.</p>}</div></div></div>}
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
