export interface TutorChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  timestamp: string;
  imagePreview?: string;
  attachmentNames?: string[];
  documentIds?: string[];
  followUps?: string[];
  sourceReferences?: string[];
}

export interface TutorSession {
  id: string;
  messages: TutorChatMessage[];
  documentIds: string[];
}

export function tutorSessionKey(ownerId: string): string {
  return `nexora_ai_tutor_session_${encodeURIComponent(ownerId || 'guest')}`;
}

export function newTutorSessionId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID() : `chat_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function readTutorSession(storage: Pick<Storage, 'getItem'>, ownerId: string): TutorSession {
  try {
    const value = storage.getItem(tutorSessionKey(ownerId));
    if (value) {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed.id === 'string' && Array.isArray(parsed.messages) && Array.isArray(parsed.documentIds)) {
        return { id: parsed.id, documentIds: parsed.documentIds.filter((id: unknown): id is string => typeof id === 'string'),
          messages: parsed.messages.filter((message: any) => message && typeof message.id === 'string' && ['user','model'].includes(message.role) && typeof message.content === 'string').slice(-50) };
      }
    }
  } catch { /* Session storage may be unavailable or contain stale data. */ }
  return { id: newTutorSessionId(), messages: [], documentIds: [] };
}

export function writeTutorSession(storage: Pick<Storage, 'setItem'>, ownerId: string, session: TutorSession): void {
  try {
    const safeMessages = session.messages.slice(-50).map(({ imagePreview: _image, ...message }) => ({ ...message, content: message.content.slice(-16000) }));
    storage.setItem(tutorSessionKey(ownerId), JSON.stringify({ ...session, messages: safeMessages, documentIds: session.documentIds.slice(-5) }));
  } catch { /* Keep the active chat usable when the browser storage quota is full. */ }
}
