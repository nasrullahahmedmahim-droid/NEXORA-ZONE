import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { supabase } from './supabase';

export interface WhiteboardRecord {
  id: string;
  owner_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  share_enabled?: boolean;
  share_can_edit?: boolean;
  canvas_state?: Record<string, unknown>;
}

export interface WhiteboardPresence {
  userId: string;
  displayName: string;
  avatarUrl: string;
  canEdit: boolean;
  cursor?: { x: number; y: number };
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured for NEXORA Meet.');
  return supabase;
}

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String(error.message);
    if (message.includes("Could not find the table 'public.nexora_whiteboards' in the schema cache")
      || message.includes('public.nexora_whiteboards') && ('code' in error && error.code === '42P01')) {
      return 'NEXORA MEET database setup is incomplete. Apply supabase/migrations/20261114120000_whiteboards.sql to the connected Supabase project, then reload this page.';
    }
    return message;
  }
  return 'Whiteboard request failed. Check your connection and try again.';
}

export const whiteboardService = {
  async listBoards(): Promise<WhiteboardRecord[]> {
    const { data, error } = await client().from('nexora_whiteboards')
      .select('id,owner_id,title,created_at,updated_at,share_enabled,share_can_edit')
      .order('updated_at', { ascending: false }).limit(100);
    if (error) throw new Error(messageOf(error));
    return (data || []) as WhiteboardRecord[];
  },

  async createBoard(ownerId: string, title = 'Untitled board'): Promise<WhiteboardRecord> {
    const { data, error } = await client().from('nexora_whiteboards')
      .insert({ owner_id: ownerId, title: title.trim().slice(0, 120) || 'Untitled board' })
      .select('id,owner_id,title,created_at,updated_at,share_enabled,share_can_edit').single();
    if (error) throw new Error(messageOf(error));
    return data as WhiteboardRecord;
  },

  async getBoard(boardId: string): Promise<WhiteboardRecord> {
    const { data, error } = await client().from('nexora_whiteboards')
      .select('id,owner_id,title,created_at,updated_at,share_enabled,share_can_edit,canvas_state').eq('id', boardId).single();
    if (error || !data) throw new Error(error ? messageOf(error) : 'This board is unavailable to your account.');
    return data as WhiteboardRecord;
  },

  async renameBoard(boardId: string, title: string): Promise<void> {
    const safeTitle = title.trim().slice(0, 120);
    if (!safeTitle) throw new Error('Enter a board title.');
    const { error } = await client().from('nexora_whiteboards').update({ title: safeTitle, updated_at: new Date().toISOString() }).eq('id', boardId);
    if (error) throw new Error(messageOf(error));
  },

  async deleteBoard(boardId: string): Promise<void> {
    const { error } = await client().from('nexora_whiteboards').delete().eq('id', boardId);
    if (error) throw new Error(messageOf(error));
  },

  async duplicateBoard(board: WhiteboardRecord, ownerId: string): Promise<WhiteboardRecord> {
    const copy = await this.createBoard(ownerId, `${board.title} copy`);
    try {
      const elements = await this.loadElements(board.id);
      await this.saveElements(copy.id, elements);
      return copy;
    } catch (error) {
      await this.deleteBoard(copy.id).catch(() => undefined);
      throw error;
    }
  },

  async loadElements(boardId: string): Promise<ExcalidrawElement[]> {
    const { data, error } = await client().from('nexora_whiteboard_elements')
      .select('element_id,element').eq('board_id', boardId).order('updated_at', { ascending: true }).limit(2000);
    if (error) throw new Error(messageOf(error));
    return (data || []).map((row: { element: ExcalidrawElement }) => row.element);
  },

  async saveElements(boardId: string, elements: readonly ExcalidrawElement[]): Promise<void> {
    if (!elements.length) return;
    if (elements.length > 200) throw new Error('Split whiteboard updates into smaller batches.');
    const rows = elements.map((element) => ({ board_id: boardId, element_id: element.id, element }));
    const bytes = new TextEncoder().encode(JSON.stringify(rows)).length;
    if (bytes > 220_000) throw new Error('This update is too large to sync. Large embedded images are not saved to the cloud yet.');
    const { error } = await client().from('nexora_whiteboard_elements').upsert(rows, { onConflict: 'board_id,element_id' });
    if (error) throw new Error(messageOf(error));
    const { error: touchError } = await client().from('nexora_whiteboards').update({ updated_at: new Date().toISOString() }).eq('id', boardId);
    if (touchError) throw new Error(messageOf(touchError));
  },

  async saveCanvasState(boardId: string, state: Record<string, unknown>): Promise<void> {
    const safeState = {
      ...(typeof state.viewBackgroundColor === 'string' ? { viewBackgroundColor: state.viewBackgroundColor } : {}),
      ...(Number.isFinite(state.gridSize) || state.gridSize === null ? { gridSize: state.gridSize } : {})
    };
    if (new TextEncoder().encode(JSON.stringify(safeState)).length > 8192) throw new Error('Board settings are too large to save.');
    const { error } = await client().from('nexora_whiteboards').update({ canvas_state: safeState, updated_at: new Date().toISOString() }).eq('id', boardId);
    if (error) throw new Error(messageOf(error));
  },

  async acceptShare(token: string): Promise<string> {
    const { data, error } = await client().rpc('nexora_accept_whiteboard_share', { token });
    if (error || !data) throw new Error(error ? messageOf(error) : 'This sharing link is invalid or has been revoked.');
    return String(data);
  },

  async setSharing(boardId: string, enabled: boolean, canEdit = true): Promise<string | null> {
    const { data, error } = await client().rpc('nexora_set_whiteboard_sharing', {
      target_board: boardId, enabled, allow_edit: canEdit
    });
    if (error) throw new Error(messageOf(error));
    return data ? String(data) : null;
  },

  async getAccess(boardId: string, userId: string): Promise<{ canEdit: boolean }> {
    const board = await this.getBoard(boardId);
    if (board.owner_id === userId) return { canEdit: true };
    const { data, error } = await client().from('nexora_whiteboard_permissions')
      .select('can_edit').eq('board_id', boardId).eq('user_id', userId).maybeSingle();
    if (error || !data) throw new Error(error ? messageOf(error) : 'You do not have permission to open this board.');
    return { canEdit: Boolean(data.can_edit) };
  },

  joinRealtime(boardId: string, presence: Omit<WhiteboardPresence, 'cursor'>, handlers: {
    onElements: (elements: ExcalidrawElement[], userId: string) => void;
    onCanvasState: (state: Record<string, unknown>, userId: string) => void;
    onCursor: (cursor: WhiteboardPresence) => void;
    onPresence: (users: WhiteboardPresence[]) => void;
    onStatus: (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error') => void;
  }) {
    const db = client();
    const drawChannel = db.channel(`nexora-whiteboard:${boardId}:draw`, {
      config: { private: true, broadcast: { self: false } }
    });
    const presenceChannel = db.channel(`nexora-whiteboard:${boardId}:presence`, {
      config: { private: true, presence: { key: presence.userId }, broadcast: { self: false } }
    });
    let drawConnected = false;
    let presenceConnected = false;
    const reportStatus = (status: string) => {
      if (drawConnected && presenceConnected) handlers.onStatus('connected');
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') handlers.onStatus('error');
      else if (status === 'CLOSED') handlers.onStatus('disconnected');
      else if (status === 'SUBSCRIBING' || drawConnected || presenceConnected) handlers.onStatus('reconnecting');
      else handlers.onStatus('connecting');
    };
    drawChannel.on('broadcast', { event: 'elements' }, (message: any) => {
      const payload = message?.payload;
      if (payload && Array.isArray(payload.elements) && typeof payload.userId === 'string') {
        handlers.onElements(payload.elements as ExcalidrawElement[], payload.userId);
      }
    });
    drawChannel.on('broadcast', { event: 'canvas-state' }, (message: any) => {
      const payload = message?.payload;
      if (payload && payload.userId !== presence.userId && payload.state && typeof payload.state === 'object') {
        handlers.onCanvasState(payload.state as Record<string, unknown>, String(payload.userId || ''));
      }
    });
    presenceChannel.on('broadcast', { event: 'cursor' }, (message: any) => {
      const value = message?.payload;
      if (value && value.userId !== presence.userId && Number.isFinite(value.x) && Number.isFinite(value.y)) {
        handlers.onCursor({ userId: String(value.userId), displayName: String(value.displayName || 'Student'), avatarUrl: String(value.avatarUrl || ''), canEdit: Boolean(value.canEdit), cursor: { x: value.x, y: value.y } });
      }
    });
    presenceChannel.on('presence', { event: 'sync' }, () => {
      const state = presenceChannel.presenceState() as Record<string, Array<Record<string, unknown>>>;
      const users = Object.values(state).flat().map((user) => ({
        userId: String(user.userId || ''), displayName: String(user.displayName || 'Student'),
        avatarUrl: String(user.avatarUrl || ''), canEdit: Boolean(user.canEdit)
      })).filter((user) => user.userId);
      handlers.onPresence(users);
    });
    handlers.onStatus('connecting');
    drawChannel.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        drawConnected = true;
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') drawConnected = false;
      reportStatus(status);
    });
    presenceChannel.subscribe(async (status: string) => {
      if (status === 'SUBSCRIBED') {
        presenceConnected = true;
        await presenceChannel.track({ ...presence, onlineAt: new Date().toISOString() });
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') presenceConnected = false;
      reportStatus(status);
    });
    return {
      sendElements: (elements: readonly ExcalidrawElement[]) => drawChannel.send({ type: 'broadcast', event: 'elements', payload: { userId: presence.userId, elements } }),
      sendCanvasState: (state: Record<string, unknown>) => drawChannel.send({ type: 'broadcast', event: 'canvas-state', payload: { userId: presence.userId, state } }),
      sendCursor: (x: number, y: number) => presenceChannel.send({ type: 'broadcast', event: 'cursor', payload: { userId: presence.userId, displayName: presence.displayName, avatarUrl: presence.avatarUrl, canEdit: presence.canEdit, x, y } }),
      close: () => { void db.removeChannel(drawChannel); void db.removeChannel(presenceChannel); }
    };
  }
};
