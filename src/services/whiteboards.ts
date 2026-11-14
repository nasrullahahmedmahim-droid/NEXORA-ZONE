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

  async createBoard(_ownerId: string, title = 'Untitled board'): Promise<WhiteboardRecord> {
    const { data: authData, error: authError } = await client().auth.getUser();
    if (authError || !authData.user) throw new Error('Sign in again before creating a whiteboard.');
    // PostgreSQL fills owner_id from auth.uid(), so the row and RLS check use
    // the exact same authenticated request context.
    const { data, error } = await client().from('nexora_whiteboards')
      .insert({ title: title.trim().slice(0, 120) || 'Untitled board' })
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
    let closed = false;
    let cursor: { x: number; y: number } | null = null;
    let lastCursorWrite = 0;
    const topic = `nexora-whiteboard:${boardId}`;
    const channel = db.channel(topic);
    const reportPresence = async () => {
      if (closed) return;
      const aliveAfter = new Date(Date.now() - 45000).toISOString();
      const { data, error } = await db.from('nexora_whiteboard_presence')
        .select('user_id,display_name,avatar_url,can_edit,cursor').eq('board_id', boardId).gt('updated_at', aliveAfter);
      if (error) throw new Error(messageOf(error));
      const users = (data || []).map((row: any) => ({
        userId: String(row.user_id), displayName: String(row.display_name || 'Student'),
        avatarUrl: String(row.avatar_url || ''), canEdit: Boolean(row.can_edit),
        ...(row.cursor && Number.isFinite(row.cursor.x) && Number.isFinite(row.cursor.y)
          ? { cursor: { x: Number(row.cursor.x), y: Number(row.cursor.y) } } : {})
      })) as WhiteboardPresence[];
      handlers.onPresence(users);
      for (const user of users) if (user.userId !== presence.userId && user.cursor) handlers.onCursor(user);
    };
    const writePresence = async () => {
      if (closed) return;
      const { error } = await db.from('nexora_whiteboard_presence').upsert({
        board_id: boardId, user_id: presence.userId, display_name: presence.displayName,
        avatar_url: presence.avatarUrl, can_edit: presence.canEdit, cursor,
        updated_at: new Date().toISOString()
      }, { onConflict: 'board_id,user_id' });
      if (error) throw new Error(messageOf(error));
    };
    const presenceChanged = () => { void reportPresence().catch(() => handlers.onStatus('reconnecting')); };

    handlers.onStatus('connecting');
    channel
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'nexora_whiteboard_elements', filter: `board_id=eq.${boardId}` }, (payload: any) => {
        const row = payload.new;
        if (row?.element && typeof row.updated_by === 'string') handlers.onElements([row.element as ExcalidrawElement], row.updated_by);
      })
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'nexora_whiteboard_presence', filter: `board_id=eq.${boardId}` }, presenceChanged)
      .on('postgres_changes' as any, { event: 'UPDATE', schema: 'public', table: 'nexora_whiteboards', filter: `id=eq.${boardId}` }, (payload: any) => {
        if (payload.new?.canvas_state && typeof payload.new.canvas_state === 'object') handlers.onCanvasState(payload.new.canvas_state, String(payload.new.owner_id || ''));
      })
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          handlers.onStatus('connected');
          void Promise.all([reportPresence(), writePresence(), whiteboardService.loadElements(boardId), whiteboardService.getBoard(boardId)])
            .then(([, , elements, board]) => {
              if (elements.length) handlers.onElements(elements, '');
              handlers.onCanvasState(board.canvas_state || {}, '');
            }).catch(() => handlers.onStatus('reconnecting'));
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') handlers.onStatus('reconnecting');
        else if (status === 'CLOSED') handlers.onStatus('disconnected');
        else if (status === 'SUBSCRIBING') handlers.onStatus('connecting');
      });
    const heartbeat = window.setInterval(() => {
      void writePresence().then(reportPresence).catch(() => handlers.onStatus('reconnecting'));
    }, 15000);

    return {
      // Scene writes are persisted to Postgres and delivered to authorized peers by Realtime.
      sendElements: async (_elements: readonly ExcalidrawElement[]) => undefined,
      sendCanvasState: async (_state: Record<string, unknown>) => undefined,
      sendCursor: (x: number, y: number) => {
        cursor = { x, y };
        if (Date.now() - lastCursorWrite < 500) return;
        lastCursorWrite = Date.now();
        void writePresence().catch(() => handlers.onStatus('reconnecting'));
      },
      close: () => {
        closed = true;
        window.clearInterval(heartbeat);
        void db.from('nexora_whiteboard_presence').delete().eq('board_id', boardId).eq('user_id', presence.userId);
        handlers.onPresence([]);
        handlers.onStatus('disconnected');
      }
    };
  }
};
