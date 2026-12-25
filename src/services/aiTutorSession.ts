export interface TutorChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  timestamp: string;
  imagePreview?: string;
  imageAttachmentCount?: number;
  /** Active-session image data. Never written to browser storage. */
  visualAttachments?: Array<{ name: string; mimeType: string; base64: string }>;
  attachmentNames?: string[];
  documentIds?: string[];
  followUps?: string[];
  sourceReferences?: string[];
}

export interface TutorSession {
  id: string;
  messages: TutorChatMessage[];
  documentIds: string[];
  title?: string;
  updatedAt?: string;
}

export function tutorSessionKey(ownerId: string): string {
  return `nexora_ai_tutor_sessions_${encodeURIComponent(ownerId || 'guest')}`;
}

export function newTutorSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // RFC4122 v4 UUID fallback so Supabase uuid columns never reject generated IDs.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function normalizeSession(value: any): TutorSession | null {
  if (!value || typeof value.id !== 'string' || !Array.isArray(value.messages) || !Array.isArray(value.documentIds)) return null;
  const messages = value.messages.filter((message: any) => message && typeof message.id === 'string' && ['user','model'].includes(message.role) && typeof message.content === 'string').slice(-50);
  return { id: value.id, title: typeof value.title === 'string' ? value.title.slice(0, 100) : messages.find((message: TutorChatMessage) => message.role === 'user')?.content.slice(0, 72) || 'New conversation', updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '', documentIds: value.documentIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 5), messages };
}

export function readTutorSessions(storage: Pick<Storage, 'getItem'>, ownerId: string): TutorSession[] {
  try {
    const value = storage.getItem(tutorSessionKey(ownerId)) || storage.getItem(`nexora_ai_tutor_session_${encodeURIComponent(ownerId || 'guest')}`);
    if (!value) return [];
    const parsed = JSON.parse(value);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map(normalizeSession).filter((session): session is TutorSession => Boolean(session)).sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 30);
  } catch { return []; }
}

export function readTutorSession(storage: Pick<Storage, 'getItem'>, ownerId: string): TutorSession {
  return readTutorSessions(storage, ownerId)[0] || { id: newTutorSessionId(), messages: [], documentIds: [], title: 'New conversation' };
}

export function upsertTutorSession(sessions: TutorSession[], session: TutorSession): TutorSession[] {
  return [session, ...sessions.filter((item) => item.id !== session.id)].sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 30);
}

export function writeTutorSessions(storage: Pick<Storage, 'setItem'>, ownerId: string, sessions: TutorSession[]): void {
  try {
    const safeSessions = sessions.slice(0, 30).map((session) => ({ ...session, title: (session.title || 'New conversation').slice(0,100), updatedAt: session.updatedAt || new Date().toISOString(), messages: session.messages.slice(-50).map(({ imagePreview: _image, visualAttachments: _visuals, ...message }) => ({ ...message, content: message.content.slice(0,16000) })), documentIds: session.documentIds.slice(0,5) }));
    storage.setItem(tutorSessionKey(ownerId), JSON.stringify(safeSessions));
  } catch { /* Keep the active chat usable if synced storage is full. */ }
}

export function writeTutorSession(storage: Pick<Storage, 'setItem' | 'getItem'>, ownerId: string, session: TutorSession): void {
  try {
    const existingText = storage.getItem(tutorSessionKey(ownerId)) || storage.getItem(`nexora_ai_tutor_session_${encodeURIComponent(ownerId || 'guest')}`);
    const existing = existingText ? JSON.parse(existingText) : [];
    const sessions = Array.isArray(existing) ? existing : [existing];
    const next = upsertTutorSession(sessions.map(normalizeSession).filter((item): item is TutorSession => Boolean(item)), { ...session, updatedAt: session.updatedAt || new Date().toISOString() });
    writeTutorSessions(storage, ownerId, next);
  } catch {
    writeTutorSessions(storage, ownerId, [session]);
  }
}
