import { Participant, Room, RoomEvent, Track } from 'livekit-client';

const DATABASE_NAME = 'nexora-classroom-recordings';
const DATABASE_VERSION = 1;
const SESSIONS_STORE = 'sessions';
const CHUNKS_STORE = 'chunks';
const CHUNK_INTERVAL_MS = 5000;

export type RecordingStatus = 'recording' | 'paused' | 'interrupted' | 'ready' | 'saved';
export interface ClassroomRecording {
  id: string;
  classroomId: string;
  classroomTitle: string;
  ownerId: string;
  startedAt: string;
  endedAt?: string;
  durationMs: number;
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
  chunkCount: number;
  status: RecordingStatus;
}
type RecordingChunk = { sessionId: string; index: number; data: Blob };
export interface RecordingStartOptions { room: Room; classroomId: string; classroomTitle: string; ownerId: string; includeTeacherMicrophone: boolean; includeDisplayAudio: boolean }
export interface RecordingAudioSource { key: string; track: MediaStreamTrack; participantName: string }

/** Returns the unique, live microphone tracks currently published through LiveKit's SFU. */
export function listLiveKitMicrophoneSources(room: Room): RecordingAudioSource[] {
  const result = new Map<string, RecordingAudioSource>();
  const participants = [room.localParticipant, ...room.remoteParticipants.values()];
  for (const participant of participants) {
    for (const publication of participant.audioTrackPublications.values()) {
      if (publication.source !== Track.Source.Microphone || publication.isMuted || !publication.track) continue;
      const track = publication.track.mediaStreamTrack;
      if (track.kind !== 'audio' || track.readyState !== 'live') continue;
      const key = `lk:${participant.identity}:${publication.trackSid || track.id}`;
      result.set(track.id, { key, track, participantName: participant.name || participant.identity });
    }
  }
  return [...result.values()];
}

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { value.onsuccess = () => resolve(value.result); value.onerror = () => reject(value.error || new Error('Recording storage request failed.')); });
}
function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error || new Error('Recording storage transaction failed.')); transaction.onabort = () => reject(transaction.error || new Error('Recording storage transaction was interrupted.')); });
}
function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('This browser does not support local recording storage.'));
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    opening.onupgradeneeded = () => {
      const database = opening.result;
      if (!database.objectStoreNames.contains(SESSIONS_STORE)) database.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
      if (!database.objectStoreNames.contains(CHUNKS_STORE)) {
        const chunks = database.createObjectStore(CHUNKS_STORE, { keyPath: ['sessionId', 'index'] });
        chunks.createIndex('sessionId', 'sessionId', { unique: false });
      }
    };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error || new Error('Could not open local recording storage.'));
    opening.onblocked = () => reject(new Error('Close another NEXORA tab to upgrade local recording storage.'));
  });
}

export async function listClassroomRecordings(ownerId: string): Promise<ClassroomRecording[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(SESSIONS_STORE, 'readonly');
    const rows = await request(transaction.objectStore(SESSIONS_STORE).getAll()) as ClassroomRecording[];
    await transactionDone(transaction);
    return rows.filter((row) => row.ownerId === ownerId).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  } finally { database.close(); }
}
export async function getRecording(id: string): Promise<ClassroomRecording | null> {
  const database = await openDatabase();
  try { const transaction = database.transaction(SESSIONS_STORE, 'readonly'); const row = await request(transaction.objectStore(SESSIONS_STORE).get(id)) as ClassroomRecording | undefined; await transactionDone(transaction); return row || null; }
  finally { database.close(); }
}
export async function keepRecordingLocally(recording: ClassroomRecording): Promise<void> {
  await saveRecording({ ...recording, status: 'ready' });
}
export async function renameClassroomRecording(recording: ClassroomRecording, title: string): Promise<ClassroomRecording> {
  const next = { ...recording, classroomTitle: title.trim().slice(0, 100) || recording.classroomTitle };
  await saveRecording(next);
  return next;
}
async function saveRecording(row: ClassroomRecording): Promise<void> {
  const database = await openDatabase();
  try { const transaction = database.transaction(SESSIONS_STORE, 'readwrite'); transaction.objectStore(SESSIONS_STORE).put(row); await transactionDone(transaction); }
  finally { database.close(); }
}
export async function deleteClassroomRecording(id: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction([SESSIONS_STORE, CHUNKS_STORE], 'readwrite');
    transaction.objectStore(SESSIONS_STORE).delete(id);
    const index = transaction.objectStore(CHUNKS_STORE).index('sessionId');
    await new Promise<void>((resolve, reject) => { const cursor = index.openKeyCursor(IDBKeyRange.only(id)); cursor.onerror = () => reject(cursor.error); cursor.onsuccess = () => { const item = cursor.result; if (!item) { resolve(); return; } transaction.objectStore(CHUNKS_STORE).delete(item.primaryKey); item.continue(); }; });
    await transactionDone(transaction);
  } finally { database.close(); }
}
export async function readRecordingBlob(id: string, mimeType: string): Promise<Blob> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(CHUNKS_STORE, 'readonly');
    const index = transaction.objectStore(CHUNKS_STORE).index('sessionId');
    const chunks = await request(index.getAll(IDBKeyRange.only(id))) as RecordingChunk[];
    await transactionDone(transaction);
    chunks.sort((a, b) => a.index - b.index);
    return new Blob(chunks.map((chunk) => chunk.data), { type: mimeType });
  } finally { database.close(); }
}
export async function writeRecordingChunks(writer: { write: (chunk: Blob) => Promise<void> }, chunks: RecordingChunk[], expectedBytes: number): Promise<number> {
  const ordered = [...chunks].sort((a, b) => a.index - b.index);
  let writtenBytes = 0;
  for (const chunk of ordered) { await writer.write(chunk.data); writtenBytes += chunk.data.size; }
  if (writtenBytes !== expectedBytes) throw new Error(`Saved ${writtenBytes} of ${expectedBytes} expected bytes. The local recording is still available for another attempt.`);
  return writtenBytes;
}
export async function markInterruptedClassroomRecordings(ownerId: string): Promise<ClassroomRecording[]> {
  const rows = await listClassroomRecordings(ownerId);
  const interrupted: ClassroomRecording[] = [];
  for (const row of rows) if (row.status === 'recording' || row.status === 'paused') {
    const updated = { ...row, status: 'interrupted' as const, endedAt: row.endedAt || new Date().toISOString() };
    await saveRecording(updated); interrupted.push(updated);
  }
  return interrupted;
}

export function supportedRecordingMimeType(): string {
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser does not support MediaRecorder. Try the latest Chrome, Edge, or Firefox.');
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export class ClassroomRecordingEngine {
  readonly id = crypto.randomUUID();
  mimeType: string;
  readonly startedAt = new Date().toISOString();
  readonly videoSize: { width: number; height: number };
  private recorder!: MediaRecorder;
  private audioContext: AudioContext;
  private destination: MediaStreamAudioDestinationNode;
  private compressor: DynamicsCompressorNode;
  private sources = new Map<string, { trackId: string; source: MediaStreamAudioSourceNode; gain: GainNode; analyser: AnalyserNode; participantName: string }>();
  private capturedDisplay: MediaStream;
  private teacherMic: MediaStream | null = null;
  private streamEnded = false;
  private closed = false;
  private chunkIndex = 0;
  private nextChunkIndex = 0;
  private bytes = 0;
  private writeFailed = false;
  private lastStorageCheck = 0;
  private lowStorageTriggered = false;
  private lowStorageWarned = false;
  private writeQueue: Promise<void> = Promise.resolve();
  private stopped = Promise.resolve();
  private stopTask: Promise<ClassroomRecording> | null = null;
  private startedAtMs = performance.now();
  private pausedAtMs = 0;
  private pausedTotalMs = 0;
  private onUpdate: (record: ClassroomRecording) => void;
  private onError: (error: Error) => void;
  private includeTeacherMicrophone: boolean;
  private row: ClassroomRecording;
  private room: Room;
  private listeners: Array<[RoomEvent, (...args: any[]) => void]> = [];
  private constructor(options: RecordingStartOptions, display: MediaStream, audioContext: AudioContext, mimeType: string, onUpdate: (record: ClassroomRecording) => void, onError: (error: Error) => void) {
    this.room = options.room; this.includeTeacherMicrophone = options.includeTeacherMicrophone; this.capturedDisplay = display; this.audioContext = audioContext; this.destination = audioContext.createMediaStreamDestination(); this.compressor = audioContext.createDynamicsCompressor(); this.compressor.threshold.value = -8; this.compressor.knee.value = 0; this.compressor.ratio.value = 16; this.compressor.attack.value = 0.004; this.compressor.release.value = 0.22; this.compressor.connect(this.destination); this.mimeType = mimeType; this.onUpdate = onUpdate; this.onError = onError;
    const videoTrack = display.getVideoTracks()[0]; const settings = videoTrack.getSettings();
    this.videoSize = { width: settings.width || 0, height: settings.height || 0 };
    this.row = { id: this.id, classroomId: options.classroomId, classroomTitle: options.classroomTitle, ownerId: options.ownerId, startedAt: this.startedAt, durationMs: 0, mimeType, width: this.videoSize.width, height: this.videoSize.height, bytes: 0, chunkCount: 0, status: 'recording' };
  }
  static async start(options: RecordingStartOptions, onUpdate: (record: ClassroomRecording) => void, onError: (error: Error) => void): Promise<ClassroomRecordingEngine> {
    if (!options.room.localParticipant) throw new Error('Join the classroom media room before starting a recording.');
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen recording requires a secure browser context with display capture support.');
    const mimeType = supportedRecordingMimeType();
    const display = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 }, frameRate: { ideal: 30, max: 30 } }, audio: options.includeDisplayAudio });
    if (!display.getVideoTracks().length) { display.getTracks().forEach((track) => track.stop()); throw new Error('Choose a screen, window, or NEXORA tab to record.'); }
    const audioContext = new AudioContext();
    try {
      await audioContext.resume();
      const engine = new ClassroomRecordingEngine(options, display, audioContext, mimeType, onUpdate, onError);
      const row = engine.row;
      await saveRecording(row);
      if (options.includeDisplayAudio) for (const audioTrack of display.getAudioTracks()) engine.addSource(`display:${audioTrack.id}`, audioTrack, 'Shared screen audio');
      if (options.includeTeacherMicrophone) {
        const liveKitMic = options.room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
        if (liveKitMic?.readyState === 'live' && options.room.localParticipant.isMicrophoneEnabled) engine.addSource(`teacher:${liveKitMic.id}`, liveKitMic, options.room.localParticipant.name || 'Teacher');
        else {
          try { engine.teacherMic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
            for (const track of engine.teacherMic.getAudioTracks()) engine.addSource(`teacher:${track.id}`, track, options.room.localParticipant.name || 'Teacher');
          } catch (cause) { engine.close(); throw new Error(`Teacher microphone permission was not granted: ${cause instanceof Error ? cause.message : String(cause)}`); }
        }
      }
      engine.reconcileRoomAudio(); engine.bindRoomEvents();
      const tracks = [display.getVideoTracks()[0], engine.destination.stream.getAudioTracks()[0]].filter(Boolean);
      if (tracks.length < 2) throw new Error('The browser could not create the mixed classroom audio track.');
      engine.recorder = new MediaRecorder(new MediaStream(tracks), mimeType ? { mimeType, videoBitsPerSecond: 3_500_000, audioBitsPerSecond: 128_000 } : undefined);
      if (!engine.mimeType && engine.recorder.mimeType) { engine.mimeType = engine.recorder.mimeType; engine.row.mimeType = engine.mimeType; await saveRecording(engine.row); }
      engine.recorder.ondataavailable = (event) => { if (event.data.size) engine.queueChunk(event.data); };
      engine.recorder.onerror = (event) => { onError(new Error(`Classroom recording failed: ${(event as ErrorEvent).message || 'MediaRecorder error'}`)); };
      engine.stopped = new Promise<void>((resolve) => { engine.recorder.onstop = () => { void engine.finishWrites().finally(resolve); }; });
      display.getVideoTracks()[0].addEventListener('ended', () => { engine.streamEnded = true; void engine.stop().catch((cause) => onError(cause instanceof Error ? cause : new Error(String(cause)))); }, { once: true });
      engine.recorder.start(CHUNK_INTERVAL_MS);
      return engine;
    } catch (cause) { display.getTracks().forEach((track) => track.stop()); await audioContext.close().catch(() => undefined); throw cause; }
  }
  get sourceCount() { return this.sources.size; }
  get remoteSourceCount() { const localPrefix = `lk:${this.room.localParticipant.identity}:`; return [...this.sources.keys()].filter((key) => key.startsWith('lk:') && !key.startsWith(localPrefix)).length; }
  get audioLevel() {
    if (!this.sources.size) return 0;
    let sum = 0;
    for (const item of this.sources.values()) { const values = new Float32Array(item.analyser.fftSize); item.analyser.getFloatTimeDomainData(values); let squareSum = 0; for (const value of values) squareSum += value * value; sum += Math.sqrt(squareSum / values.length); }
    return Math.min(1, sum / this.sources.size * 3.5);
  }
  get isPaused() { return this.recorder?.state === 'paused'; }
  get durationMs() { const end = this.isPaused ? this.pausedAtMs : performance.now(); return Math.max(0, end - this.startedAtMs - this.pausedTotalMs); }
  get snapshot(): ClassroomRecording { return { ...this.row, durationMs: this.durationMs, bytes: this.bytes, chunkCount: this.chunkIndex, status: this.isPaused ? 'paused' : this.closed ? 'ready' : 'recording' }; }
  private addSource(key: string, track: MediaStreamTrack, participantName: string) {
    if (track.kind !== 'audio' || track.readyState !== 'live' || this.sources.has(key) || this.closed) return;
    const source = this.audioContext.createMediaStreamSource(new MediaStream([track])); const gain = this.audioContext.createGain(); const analyser = this.audioContext.createAnalyser(); analyser.fftSize = 256; gain.gain.value = 1; source.connect(gain).connect(analyser).connect(this.compressor);
    this.sources.set(key, { trackId: track.id, source, gain, analyser, participantName }); this.onUpdate(this.snapshot);
  }
  private removeSource(key: string) { const entry = this.sources.get(key); if (!entry) return; entry.source.disconnect(); entry.gain.disconnect(); entry.analyser.disconnect(); this.sources.delete(key); if (!this.closed) this.onUpdate(this.snapshot); }
  private reconcileRoomAudio() {
    const active = new Set<string>();
    const localPrefix = `lk:${this.room.localParticipant.identity}:`;
    for (const source of listLiveKitMicrophoneSources(this.room)) {
      if (!this.includeTeacherMicrophone && source.key.startsWith(localPrefix)) continue;
      active.add(source.key); this.addSource(source.key, source.track, source.participantName);
    }
    for (const key of this.sources.keys()) if (key.startsWith('lk:') && !active.has(key)) this.removeSource(key);
  }
  private bindRoomEvents() {
    const reconcile = () => this.reconcileRoomAudio();
    const handlers: Array<[RoomEvent, (...args: any[]) => void]> = [
      [RoomEvent.TrackSubscribed, (_track, publication) => { if (publication.kind === Track.Kind.Audio && publication.source === Track.Source.Microphone) reconcile(); }],
      [RoomEvent.TrackUnsubscribed, (_track, publication) => { if (publication.kind === Track.Kind.Audio && publication.source === Track.Source.Microphone) reconcile(); }],
      [RoomEvent.TrackPublished, () => reconcile()],
      [RoomEvent.TrackUnpublished, () => reconcile()],
      [RoomEvent.TrackMuted, () => reconcile()],
      [RoomEvent.TrackUnmuted, () => reconcile()],
      [RoomEvent.ParticipantConnected, () => reconcile()],
      [RoomEvent.ParticipantDisconnected, (participant) => { for (const key of this.sources.keys()) if (key.startsWith(`lk:${participant.identity}:`)) this.removeSource(key); }],
      [RoomEvent.LocalTrackPublished, () => reconcile()],
      [RoomEvent.LocalTrackUnpublished, () => reconcile()]
    ];
    for (const [event, handler] of handlers) { this.room.on(event, handler as never); this.listeners.push([event, handler]); }
  }
  private queueChunk(data: Blob) {
    if (this.writeFailed) return;
    const index = this.nextChunkIndex++;
    this.writeQueue = this.writeQueue.then(async () => {
      if (this.writeFailed) return;
      const nextBytes = this.bytes + data.size; const nextCount = this.chunkIndex + 1;
      const database = await openDatabase();
      try { const transaction = database.transaction([CHUNKS_STORE, SESSIONS_STORE], 'readwrite'); transaction.objectStore(CHUNKS_STORE).put({ sessionId: this.id, index, data } satisfies RecordingChunk); transaction.objectStore(SESSIONS_STORE).put({ ...this.snapshot, bytes: nextBytes, chunkCount: nextCount, durationMs: this.durationMs }); await transactionDone(transaction); this.bytes = nextBytes; this.chunkIndex = nextCount; this.row.bytes = nextBytes; this.row.chunkCount = nextCount; }
      finally { database.close(); }
      await this.checkStorageSpace();
      this.onUpdate(this.snapshot);
    }).catch((cause) => { this.writeFailed = true; this.onError(new Error(`Recording storage failed; saved chunks were preserved. ${cause instanceof Error ? cause.message : String(cause)}`)); void this.stop().catch(() => undefined); });
  }
  private async checkStorageSpace() {
    if (!navigator.storage?.estimate || Date.now() - this.lastStorageCheck < 30_000 || this.lowStorageTriggered) return;
    this.lastStorageCheck = Date.now();
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    const remaining = quota - usage;
    if (quota > 0 && remaining < 40 * 1024 * 1024) { this.lowStorageTriggered = true; this.onError(new Error('Browser storage is almost full. Recording is stopping safely; save the local recording before starting another.')); void this.stop().catch(() => undefined); }
    else if (quota > 0 && remaining < 250 * 1024 * 1024 && !this.lowStorageWarned) { this.lowStorageWarned = true; this.onError(new Error('Less than 250 MB of browser storage remains. Stop and export this recording soon.')); }
  }
  pause() { if (this.recorder.state === 'recording') { this.pausedAtMs = performance.now(); this.recorder.pause(); this.row.status = 'paused'; void saveRecording(this.snapshot); this.onUpdate(this.snapshot); } }
  resume() { if (this.recorder.state === 'paused') { this.pausedTotalMs += performance.now() - this.pausedAtMs; this.pausedAtMs = 0; this.recorder.resume(); this.row.status = 'recording'; void saveRecording(this.snapshot); this.onUpdate(this.snapshot); } }
  stop(): Promise<ClassroomRecording> {
    if (!this.stopTask) this.stopTask = this.finalize();
    return this.stopTask;
  }
  private async finalize(): Promise<ClassroomRecording> {
    if (!this.closed) {
      this.closed = true; this.row.endedAt = new Date().toISOString(); this.row.status = 'ready';
      for (const [event, handler] of this.listeners) this.room.off(event, handler as never);
      this.listeners = [];
      for (const key of this.sources.keys()) this.removeSource(key);
      this.capturedDisplay.getTracks().forEach((track) => track.stop()); this.teacherMic?.getTracks().forEach((track) => track.stop());
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      await this.stopped; await this.finishWrites(); await this.audioContext.close().catch(() => undefined);
      this.row = { ...this.snapshot, endedAt: this.row.endedAt, status: 'ready' };
      await saveRecording(this.row); this.onUpdate(this.row);
    }
    return { ...this.row };
  }
  private async finishWrites() { await this.writeQueue; }
  close() { if (this.closed) return; this.closed = true; for (const [event, handler] of this.listeners) this.room.off(event, handler as never); this.listeners = []; for (const key of this.sources.keys()) this.removeSource(key); this.capturedDisplay.getTracks().forEach((track) => track.stop()); this.teacherMic?.getTracks().forEach((track) => track.stop()); if (this.recorder?.state !== 'inactive') this.recorder?.stop(); void this.stopped.then(() => this.finishWrites()).finally(() => this.audioContext.close().catch(() => undefined)); }
}

const activeExports = new Set<string>();
export async function saveRecordingToDevice(recording: ClassroomRecording): Promise<void> {
  if (activeExports.has(recording.id)) throw new Error('This recording is already being exported.');
  activeExports.add(recording.id);
  try {
  const current = await getRecording(recording.id);
  if (!current || current.status === 'recording' || current.status === 'paused') throw new Error('Stop the recording before exporting it.');
  recording = current;
  if (!recording.chunkCount || !recording.bytes) throw new Error('This recording has no saved media chunks.');
  const filename = `NEXORA_Classroom_${recording.classroomTitle.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 60)}_${recording.startedAt.slice(0, 10)}.${recording.mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
  const picker = (window as Window & { showSaveFilePicker?: (options: unknown) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }> }> }).showSaveFilePicker;
  if (picker) {
    const handle = await picker({ suggestedName: filename, types: [{ description: 'Classroom video', accept: { [recording.mimeType.split(';')[0]]: [recording.mimeType.includes('mp4') ? '.mp4' : '.webm'] } }] });
    const writer = await handle.createWritable();
    const database = await openDatabase();
    try {
      const transaction = database.transaction(CHUNKS_STORE, 'readonly'); const index = transaction.objectStore(CHUNKS_STORE).index('sessionId');
      const chunks = await request(index.getAll(IDBKeyRange.only(recording.id))) as RecordingChunk[];
      await transactionDone(transaction);
      chunks.sort((a, b) => a.index - b.index);
      await writeRecordingChunks(writer, chunks, recording.bytes);
      await writer.close();
    } catch (cause) { await writer.abort().catch(() => undefined); throw cause; }
    finally { database.close(); }
  } else {
    const blob = await readRecordingBlob(recording.id, recording.mimeType);
    if (blob.size !== recording.bytes) throw new Error('The recording is incomplete in local storage. It remains available for recovery.');
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  await saveRecording({ ...recording, status: 'saved' });
  } finally { activeExports.delete(recording.id); }
}
