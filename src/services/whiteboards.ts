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

function realtimeDiagnostic(event: string, details: Record<string, unknown>) {
  if (import.meta.env.DEV) console.info('[NEXORA-REALTIME]', JSON.stringify({ event, time: new Date().toISOString(), ...details }));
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
  async prepareRealtimeAuth(userId: string): Promise<void> {
    const db = client();
    const { data, error } = await db.auth.getSession();
    if (error || !data.session?.access_token || data.session.user.id !== userId) {
      throw new Error('Your NEXORA sign-in is not ready for Smart Board realtime. Sign in again, then retry.');
    }
    await db.realtime.setAuth(data.session.access_token);
    let endpoint = 'configured-supabase-project';
    try { endpoint = new URL((db.realtime as any).endPoint).host; } catch { /* Keep the non-secret fallback label. */ }
    realtimeDiagnostic('auth-ready', { userId, provider: 'supabase-realtime', endpoint });
  },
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
      .select('id,owner_id,title,created_at,updated_at,share_enabled,share_can_edit,canvas_state').eq('id', boardId).maybeSingle();
    if (error) throw new Error(messageOf(error));
    if (!data) throw new Error('This board is unavailable to your account. If it is part of a classroom, the classroom Smart Board member-access migration must be applied to the configured Supabase project.');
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
    if (error) throw new Error(messageOf(error));
    // A classroom presentation may authorize this member through classroom
    // membership without creating an individual whiteboard share row. The
    // caller provides the server-derived classroom edit decision.
    if (!data) return { canEdit: false };
    return { canEdit: Boolean(data.can_edit) };
  },

  joinRealtime(boardId: string, presence: Omit<WhiteboardPresence, 'cursor'>, handlers: {
    onElements: (elements: ExcalidrawElement[], userId: string) => void;
    onCanvasState: (state: Record<string, unknown>, userId: string) => void;
    onCursor: (cursor: WhiteboardPresence) => void;
    onPresence: (users: WhiteboardPresence[]) => void;
    onStatus: (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error', detail?: string) => void;
  }, context: { classroomId?: string; meetingId?: string } = {}) {
    const db = client();
    let closed = false;
    const topic = `nexora-whiteboard:${boardId}`;
    const diagnosticContext = { userId: presence.userId, classroomId: context.classroomId || null, meetingId: context.meetingId || null, boardId, provider: 'supabase-realtime', topic };
    realtimeDiagnostic('channel-initializing', diagnosticContext);
    const editChannel = db.channel(`${topic}:edit`, {
      config: { private: true, broadcast: { ack: true, self: false } }
    });
    const presenceChannel = db.channel(`${topic}:presence`, {
      config: { private: true, broadcast: { ack: true, self: false }, presence: { key: `${presence.userId}:${crypto.randomUUID()}` } }
    });
    let editReady = false;
    let presenceReady = false;
    let previousReady = false;
    let lastChannelFailure: 'error' | 'disconnected' | null = null;
    let lastChannelError = '';
    // Pointer movement can produce dozens of updates per second for the same
    // Excalidraw element. Keep only its newest full scene value and serialize
    // broadcasts so intermediate packets cannot outrun or replace the final path.
    const pendingElements = new Map<string, ExcalidrawElement>();
    const seenEventIds = new Set<string>();
    let elementFlushTimer: number | null = null;
    let elementFlushInFlight = false;
    let elementRetryCount = 0;
    const queueElements = (elements: readonly ExcalidrawElement[]) => {
      for (const element of elements) pendingElements.set(element.id, element);
      if (elementFlushTimer !== null || elementFlushInFlight || !editReady || closed) return;
      // Coalesce high-frequency pointer samples into a smooth ~20fps stream.
      elementFlushTimer = window.setTimeout(() => { elementFlushTimer = null; void flushElements(); }, 50);
    };
    const flushElements = async () => {
      if (closed || !editReady || elementFlushInFlight || !pendingElements.size) return;
      elementFlushInFlight = true;
      const batch: ExcalidrawElement[] = [];
      let bytes = 0;
      for (const [id, element] of pendingElements) {
        const size = new TextEncoder().encode(JSON.stringify(element)).length;
        if (batch.length && bytes + size > 200_000) break;
        batch.push(element); bytes += size; pendingElements.delete(id);
      }
      try {
        const eventId = crypto.randomUUID();
        const status = await editChannel.send({ type: 'broadcast', event: 'elements', payload: { eventId, boardId, senderId: presence.userId, elements: batch } });
        realtimeDiagnostic('publish-result', { ...diagnosticContext, eventName: 'elements', eventId, count: batch.length, operationIds: batch.map((element) => element.id), status });
        if (status !== 'ok') {
          for (const element of batch) if (!pendingElements.has(element.id)) pendingElements.set(element.id, element);
          elementRetryCount++;
          lastChannelFailure = 'error'; lastChannelError = `Realtime rejected the drawing broadcast (${status}).`;
          handlers.onStatus('error', lastChannelError);
        } else { elementRetryCount = 0; lastChannelFailure = null; lastChannelError = ''; }
      } catch (error) {
        for (const element of batch) if (!pendingElements.has(element.id)) pendingElements.set(element.id, element);
        elementRetryCount++;
        lastChannelFailure = 'error'; lastChannelError = error instanceof Error ? error.message : 'Realtime drawing broadcast failed.';
        handlers.onStatus('error', lastChannelError);
      } finally {
        elementFlushInFlight = false;
        if (pendingElements.size && editReady && !closed) {
          const delay = lastChannelFailure ? Math.min(2000, 250 * (2 ** Math.min(elementRetryCount - 1, 3))) : 0;
          elementFlushTimer = window.setTimeout(() => { elementFlushTimer = null; void flushElements(); }, delay);
        }
      }
    };
    let pendingCanvasState: Record<string, unknown> | null = null;
    let lastCursorBroadcast = 0;
    const publishStatus = () => {
      // Presence is supplementary; live drawing is ready when the edit channel joins.
      const ready = editReady;
      if (ready && !previousReady) {
        lastChannelFailure = null;
        lastChannelError = '';
        handlers.onStatus('connected');
        if (pendingElements.size) queueElements([]);
        if (pendingCanvasState) {
          const state = pendingCanvasState; pendingCanvasState = null;
        void editChannel.send({ type: 'broadcast', event: 'canvas_state', payload: { eventId: crypto.randomUUID(), boardId, senderId: presence.userId, state } })
            .then((status) => { if (status !== 'ok') { pendingCanvasState = state; handlers.onStatus('reconnecting'); } });
        }
      } else if (!ready) handlers.onStatus(lastChannelFailure || (editReady || presenceReady ? 'reconnecting' : 'connecting'), lastChannelError);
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
        const structurallyValid = typeof payload?.eventId === 'string' && payload?.boardId === boardId && typeof payload?.senderId === 'string' && Array.isArray(payload?.elements) && payload.elements.length <= 200
          && payload.elements.every((element: any) => element && typeof element.id === 'string' && typeof element.type === 'string'
            && Number.isFinite(element.version) && Number.isFinite(element.versionNonce));
        const duplicate = structurallyValid && seenEventIds.has(payload.eventId);
        const valid = structurallyValid && !duplicate;
        if (valid) {
          seenEventIds.add(payload.eventId);
          if (seenEventIds.size > 2000) seenEventIds.delete(seenEventIds.values().next().value!);
        }
        realtimeDiagnostic(valid ? 'receive' : 'event-rejected', { ...diagnosticContext, eventName: 'elements', eventId: payload?.eventId || null, senderId: payload?.senderId || null, count: Array.isArray(payload?.elements) ? payload.elements.length : null, operationIds: Array.isArray(payload?.elements) ? payload.elements.map((element: any) => element?.id).filter(Boolean) : [], reason: duplicate ? 'Duplicate event ID.' : valid ? null : 'Expected eventId, matching boardId, senderId, and at most 200 Excalidraw elements with id, type, version, and versionNonce.' });
        if (valid) handlers.onElements(payload.elements as ExcalidrawElement[], payload.senderId);
      })
      .on('broadcast', { event: 'canvas_state' }, ({ payload }: any) => {
        const valid = typeof payload?.eventId === 'string' && payload?.boardId === boardId && payload?.state && typeof payload.state === 'object' && typeof payload.senderId === 'string';
        const duplicate = valid && seenEventIds.has(payload.eventId);
        if (valid && !duplicate) {
          seenEventIds.add(payload.eventId);
          if (seenEventIds.size > 2000) seenEventIds.delete(seenEventIds.values().next().value!);
        }
        realtimeDiagnostic(valid && !duplicate ? 'receive' : 'event-rejected', { ...diagnosticContext, eventName: 'canvas_state', eventId: payload?.eventId || null, senderId: payload?.senderId, accepted: Boolean(valid && !duplicate), reason: duplicate ? 'Duplicate event ID.' : valid ? null : 'Invalid event envelope.' });
        if (valid && !duplicate) {
          handlers.onCanvasState(payload.state as Record<string, unknown>, payload.senderId);
        }
      })
      .subscribe((status: string, error?: any) => {
        editReady = status === 'SUBSCRIBED';
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { lastChannelFailure = 'error'; lastChannelError = String(error?.message || (status === 'TIMED_OUT' ? 'Realtime channel subscription timed out.' : 'Realtime channel authorization failed.')); }
        if (status === 'CLOSED') { lastChannelFailure = 'disconnected'; lastChannelError = 'Realtime channel closed.'; }
        realtimeDiagnostic('subscription-status', { ...diagnosticContext, channel: `${topic}:edit`, status, error: error ? { message: String(error.message || error), code: error.code || null, reason: error.reason || null } : null });
        publishStatus();
      });
    presenceChannel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('broadcast', { event: 'cursor' }, ({ payload }: any) => {
        const valid = typeof payload?.eventId === 'string' && payload?.boardId === boardId
          && payload?.cursor && typeof payload.senderId === 'string' && payload.senderId !== presence.userId
          && Number.isFinite(payload.cursor.x) && Number.isFinite(payload.cursor.y);
        if (valid) {
          const duplicate = seenEventIds.has(payload.eventId);
          if (!duplicate) {
            seenEventIds.add(payload.eventId);
            if (seenEventIds.size > 2000) seenEventIds.delete(seenEventIds.values().next().value!);
            handlers.onCursor({ ...payload.participant, cursor: { x: payload.cursor.x, y: payload.cursor.y } });
          }
        }
      })
      .subscribe((status: string, error?: any) => {
        presenceReady = status === 'SUBSCRIBED';
        if (presenceReady) {
          void presenceChannel.track({
            userId: presence.userId, displayName: presence.displayName,
            avatarUrl: presence.avatarUrl, canEdit: presence.canEdit
          }).then(syncPresence).catch((error) => { lastChannelFailure = 'error'; lastChannelError = String(error?.message || 'Realtime presence authorization failed.'); publishStatus(); });
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { lastChannelFailure = 'error'; lastChannelError = String(error?.message || (status === 'TIMED_OUT' ? 'Realtime channel subscription timed out.' : 'Realtime channel authorization failed.')); }
        if (status === 'CLOSED') { lastChannelFailure = 'disconnected'; lastChannelError = 'Realtime channel closed.'; }
        realtimeDiagnostic('subscription-status', { ...diagnosticContext, channel: `${topic}:presence`, status, error: error ? { message: String(error.message || error), code: error.code || null, reason: error.reason || null } : null });
        publishStatus();
      });

    return {
      sendElements: async (elements: readonly ExcalidrawElement[]) => {
        if (closed || !elements.length) return;
        realtimeDiagnostic('publish-attempt', { ...diagnosticContext, eventName: 'elements', count: elements.length, operationIds: elements.map((element) => element.id), editReady });
        queueElements(elements);
      },
      sendCanvasState: async (state: Record<string, unknown>) => {
        if (closed) return;
        if (!editReady) { pendingCanvasState = state; return; }
        const status = await editChannel.send({
          type: 'broadcast', event: 'canvas_state', payload: { eventId: crypto.randomUUID(), boardId, senderId: presence.userId, state }
        });
        realtimeDiagnostic('publish-result', { ...diagnosticContext, eventName: 'canvas_state', status });
        if (status !== 'ok') { lastChannelFailure = 'error'; lastChannelError = `Realtime rejected the board settings broadcast (${status}).`; handlers.onStatus('error', lastChannelError); }
      },
      sendCursor: (x: number, y: number) => {
        if (closed || !presenceReady || Date.now() - lastCursorBroadcast < 80) return;
        lastCursorBroadcast = Date.now();
        void presenceChannel.send({ type: 'broadcast', event: 'cursor', payload: {
          eventId: crypto.randomUUID(), boardId, senderId: presence.userId, cursor: { x, y },
          participant: { userId: presence.userId, displayName: presence.displayName, avatarUrl: presence.avatarUrl, canEdit: presence.canEdit }
        } }).then((status) => { if (status !== 'ok') { lastChannelFailure = 'error'; lastChannelError = `Realtime rejected the cursor broadcast (${status}).`; handlers.onStatus('error', lastChannelError); } });
      },
      close: () => {
        closed = true;
        if (elementFlushTimer !== null) window.clearTimeout(elementFlushTimer);
        void Promise.all([db.removeChannel(editChannel), db.removeChannel(presenceChannel)]);
        handlers.onPresence([]);
        handlers.onStatus('disconnected');
      }
    };
  }
};
