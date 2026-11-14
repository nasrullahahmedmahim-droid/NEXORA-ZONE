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
      return 'Whiteboards are not installed in this Supabase project. In Supabase Dashboard → SQL Editor, run supabase/migrations/20261114120000_whiteboards.sql, then reload NEXORA.';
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

  async createBoard(title = 'Untitled board'): Promise<WhiteboardRecord> {
    const { data: authData, error: authError } = await client().auth.getUser();
    if (authError || !authData.user) throw new Error('Sign in again before creating a whiteboard.');
    // Include the exact identity returned by Supabase Auth. Insert without
    // RETURNING so a SELECT-policy failure cannot be mistaken for an INSERT
    // RLS failure; read the new row separately to identify which check failed.
    const boardId = crypto.randomUUID();
    const { data, error } = await client().from('nexora_whiteboards')
      .insert({ id: boardId, owner_id: authData.user.id, title: title.trim().slice(0, 120) || 'Untitled board' });
    if (error) {
      if (error.code === '42501' || error.message.toLowerCase().includes('row-level security')) {
        const diagnostics = [error.code && `code ${error.code}`, error.message,
          error.details && `details: ${error.details}`, error.hint && `hint: ${error.hint}`].filter(Boolean).join(' · ');
        throw new Error(`Supabase rejected whiteboard creation for signed-in user ${authData.user.id}. ${diagnostics}`);
      }
      throw new Error(messageOf(error));
    }
    try {
      return await this.getBoard(boardId);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`The board row was inserted, but this account cannot read it back. Check the SELECT policy on public.nexora_whiteboards. ${detail}`);
    }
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

  async duplicateBoard(board: WhiteboardRecord): Promise<WhiteboardRecord> {
    const copy = await this.createBoard(`${board.title} copy`);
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
    let closed = false;
    const topic = `nexora-whiteboard:${boardId}`;
    const editChannel = db.channel(`${topic}:edit`, {
      config: { private: true, broadcast: { ack: false, self: false } }
    });
    const presenceChannel = db.channel(`${topic}:presence`, {
      config: { private: true, broadcast: { ack: false, self: false }, presence: { key: `${presence.userId}:${crypto.randomUUID()}` } }
    });
    let editReady = false;
    let presenceReady = false;
    let previousReady = false;
    let lastCursorBroadcast = 0;
    const publishStatus = () => {
      const ready = editReady && presenceReady;
      if (ready && !previousReady) handlers.onStatus('connected');
      else if (!ready) handlers.onStatus(editReady || presenceReady ? 'reconnecting' : 'connecting');
      previousReady = ready;
    };
    const syncPresence = () => {
      const state = presenceChannel.presenceState() as Record<string, Array<WhiteboardPresence>>;
      const people = new Map<string, WhiteboardPresence>();
      for (const entries of Object.values(state)) for (const person of entries) {
        if (person?.userId && !people.has(person.userId)) people.set(person.userId, {
          userId: person.userId, displayName: person.displayName || 'Student',
          avatarUrl: person.avatarUrl || '', canEdit: Boolean(person.canEdit)
        });
      }
      handlers.onPresence(Array.from(people.values()));
    };
    handlers.onStatus('connecting');
    editChannel
      .on('broadcast', { event: 'elements' }, ({ payload }: any) => {
        if (Array.isArray(payload?.elements) && typeof payload?.senderId === 'string') {
          handlers.onElements(payload.elements as ExcalidrawElement[], payload.senderId);
        }
      })
      .on('broadcast', { event: 'canvas_state' }, ({ payload }: any) => {
        if (payload?.state && typeof payload.state === 'object' && typeof payload.senderId === 'string') {
          handlers.onCanvasState(payload.state as Record<string, unknown>, payload.senderId);
        }
      })
      .subscribe((status: string) => {
        editReady = status === 'SUBSCRIBED';
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') handlers.onStatus('error');
        if (status === 'CLOSED') handlers.onStatus('disconnected');
        publishStatus();
      });
    presenceChannel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('broadcast', { event: 'cursor' }, ({ payload }: any) => {
        if (payload?.cursor && typeof payload.senderId === 'string' && payload.senderId !== presence.userId
          && Number.isFinite(payload.cursor.x) && Number.isFinite(payload.cursor.y)) {
          handlers.onCursor({ ...payload.participant, cursor: { x: payload.cursor.x, y: payload.cursor.y } });
        }
      })
      .subscribe((status: string) => {
        presenceReady = status === 'SUBSCRIBED';
        if (presenceReady) {
          void presenceChannel.track({
            userId: presence.userId, displayName: presence.displayName,
            avatarUrl: presence.avatarUrl, canEdit: presence.canEdit
          }).then(syncPresence).catch(() => handlers.onStatus('reconnecting'));
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') handlers.onStatus('error');
        if (status === 'CLOSED') handlers.onStatus('disconnected');
        publishStatus();
      });

    return {
      sendElements: async (elements: readonly ExcalidrawElement[]) => {
        if (closed || !editReady || !elements.length) return;
        const status = await editChannel.send({
          type: 'broadcast', event: 'elements', payload: { senderId: presence.userId, elements }
        });
        if (status !== 'ok') handlers.onStatus('reconnecting');
      },
      sendCanvasState: async (state: Record<string, unknown>) => {
        if (closed || !editReady) return;
        const status = await editChannel.send({
          type: 'broadcast', event: 'canvas_state', payload: { senderId: presence.userId, state }
        });
        if (status !== 'ok') handlers.onStatus('reconnecting');
      },
      sendCursor: (x: number, y: number) => {
        if (closed || !presenceReady || Date.now() - lastCursorBroadcast < 80) return;
        lastCursorBroadcast = Date.now();
        void presenceChannel.send({ type: 'broadcast', event: 'cursor', payload: {
          senderId: presence.userId, cursor: { x, y },
          participant: { userId: presence.userId, displayName: presence.displayName, avatarUrl: presence.avatarUrl, canEdit: presence.canEdit }
        } }).then((status) => { if (status !== 'ok') handlers.onStatus('reconnecting'); });
      },
      close: () => {
        closed = true;
        void Promise.all([db.removeChannel(editChannel), db.removeChannel(presenceChannel)]);
        handlers.onPresence([]);
        handlers.onStatus('disconnected');
      }
    };
  }
};
