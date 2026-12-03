import { supabase } from './supabase';

export interface ClassroomRecord {
  id: string;
  owner_id: string;
  title: string;
  meeting_code: string;
  status: 'active' | 'ended';
  is_locked: boolean;
  created_at: string;
}
export interface ClassroomMember { user_id: string; role: 'host' | 'teacher' | 'student'; joined_at: string; hand_raised: boolean; can_edit_board: boolean; can_edit_code: boolean; can_share_screen: boolean }
export interface ClassroomMessage { id: string; user_id: string; display_name: string; content: string; created_at: string }
export interface ScreenAnnotation { id: string; tool: 'pen' | 'highlighter' | 'eraser' | 'arrow' | 'rectangle' | 'text' | 'laser'; color: string; points: Array<{ x: number; y: number }>; text?: string }
export type ClassroomPresentationMode = 'meeting' | 'smartboard' | 'code' | 'screen';
export type ClassroomBoardPermissionMode = 'teacher_only' | 'view_only' | 'collaborative';
export function canEditPresentedBoard(mode: ClassroomBoardPermissionMode, role: ClassroomMember['role'], granted: boolean): boolean {
  if (role === 'host' || role === 'teacher') return true;
  return mode === 'collaborative' && granted;
}
export interface ClassroomCodeState { language: 'c' | 'cpp' | 'python'; source: string; stdin: string; stdout: string; stderr: string; status: string; diagnostics: string; ai_enabled?: boolean }
export const DEFAULT_CLASSROOM_CODE: ClassroomCodeState = { language: 'python', source: 'print("Hello, classroom!")\n', stdin: '', stdout: '', stderr: '', status: 'READY', diagnostics: '', ai_enabled: false };
export interface ClassroomDetails {
  classroom: ClassroomRecord;
  membership: ClassroomMember;
  members: ClassroomMember[];
  presentation: { classroom_id: string; presenter_id: string | null; mode: ClassroomPresentationMode; board_id: string | null; share_token: string | null; board_permission_mode: ClassroomBoardPermissionMode; scene_id: string | null; version: number; annotation_state: ScreenAnnotation[]; annotation_version: number; code_state: ClassroomCodeState; code_version: number } | null;
  chat: ClassroomMessage[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!supabase) throw new Error('NEXORA sign-in is unavailable because Supabase is not configured.');
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) throw new Error('Sign in to create or join a Live Classroom.');
  const controller = new AbortController(); const timeout = window.setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch(`/api/classrooms${path}`, {
      ...init, signal: init?.signal || controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}`, ...init?.headers }
    });
  } catch (cause) {
    if ((cause as { name?: string })?.name === 'AbortError') throw new Error('The classroom server did not respond within 20 seconds. The result is unknown; refresh the classroom list before trying again to avoid creating a duplicate.');
    if (cause instanceof TypeError) throw new Error('Could not reach the NEXORA classroom server. Check the connection and retry.');
    throw cause;
  } finally { window.clearTimeout(timeout); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 404 && payload.error === 'NEXORA API route not found.') {
      throw new Error('The running NEXORA server is older than the Live Classroom API. Restart the NEXORA server and retry; no classroom was created.');
    }
    throw new Error(payload.error || 'The classroom request failed.');
  }
  return payload as T;
}

export const classroomService = {
  create(title: string) { return request<{ classroom: ClassroomRecord; membership: ClassroomMember; invitePath: string }>('/', { method: 'POST', body: JSON.stringify({ title }) }); },
  join(code: string) { return request<{ classroom: ClassroomRecord; membership: ClassroomMember }>('/join', { method: 'POST', body: JSON.stringify({ code }) }); },
  details(id: string) { return request<ClassroomDetails>(`/${encodeURIComponent(id)}`); },
  token(id: string, displayName: string) { return request<{ url: string; token: string; roomName: string }>(`/${encodeURIComponent(id)}/token`, { method: 'POST', body: JSON.stringify({ displayName }) }); },
  leave(id: string) { return request<{ left: boolean }>(`/${encodeURIComponent(id)}/leave`, { method: 'POST' }); },
  end(id: string) { return request<{ ended: boolean }>(`/${encodeURIComponent(id)}/end`, { method: 'POST' }); },
  present(id: string, mode: ClassroomPresentationMode, boardId?: string | null, shareToken?: string | null) {
    return request<{ presentation: ClassroomDetails['presentation'] }>(`/${encodeURIComponent(id)}/presentation`, { method: 'PATCH', body: JSON.stringify({ mode, boardId, shareToken }) });
  },
  setBoardPermissionMode(id: string, boardPermissionMode: ClassroomBoardPermissionMode) {
    return request<{ boardPermissionMode: ClassroomBoardPermissionMode }>(`/${encodeURIComponent(id)}/board-permissions`, { method: 'PATCH', body: JSON.stringify({ boardPermissionMode }) });
  },
  saveCode(id: string, state: ClassroomCodeState, expectedVersion: number) {
    return request<{ code: ClassroomCodeState; version: number }>(`/${encodeURIComponent(id)}/code`, { method: 'PATCH', body: JSON.stringify({ ...state, expectedVersion }) });
  },
  sendMessage(id: string, content: string, displayName: string) {
    return request<{ message: ClassroomMessage }>(`/${encodeURIComponent(id)}/chat`, { method: 'POST', body: JSON.stringify({ content, displayName }) });
  },
  raiseHand(id: string, raised: boolean) {
    return request<{ handRaised: boolean }>(`/${encodeURIComponent(id)}/hand`, { method: 'PATCH', body: JSON.stringify({ raised }) });
  },
  lock(id: string, locked: boolean) {
    return request<{ locked: boolean }>(`/${encodeURIComponent(id)}/lock`, { method: 'PATCH', body: JSON.stringify({ locked }) });
  },
  setMemberRole(id: string, userId: string, role: 'teacher' | 'student') {
    return request<{ userId: string; role: 'teacher' | 'student' }>(`/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
  },
  setCodeAccess(id: string, userId: string, canEdit: boolean) {
    return request<{ userId: string; canEditCode: boolean }>(`/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/code-access`, { method: 'PATCH', body: JSON.stringify({ canEdit }) });
  },
  setBoardAccess(id: string, userId: string, canEdit: boolean) {
    return request<{ userId: string; canEditBoard: boolean }>(`/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/board-access`, { method: 'PATCH', body: JSON.stringify({ canEdit }) });
  },
  saveAnnotations(id: string, annotations: ScreenAnnotation[], expectedVersion: number) {
    return request<{ annotations: ScreenAnnotation[]; version: number }>(`/${encodeURIComponent(id)}/annotations`, { method: 'PATCH', body: JSON.stringify({ annotations, expectedVersion }) });
  }
};
