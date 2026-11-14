import { createClient, RealtimeChannel } from '@supabase/supabase-js';
import { MessageItem } from '../types';

// Environment variables
declare global {
  interface Window {
    __NEXORA_SUPABASE_CONFIG__?: { url?: string; anonKey?: string };
  }
}

const runtimeConfig = typeof window !== 'undefined' ? window.__NEXORA_SUPABASE_CONFIG__ : undefined;
const rawUrl = runtimeConfig?.url || (import.meta as any).env?.VITE_SUPABASE_URL || '';
const supabaseUrl = rawUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
const supabaseAnonKey = runtimeConfig?.anonKey || (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || '';
const expectedSupabaseProject = 'iwgbsvhjdbfixkkblkpj';

export const supabaseConfigurationError = !supabaseUrl || !supabaseAnonKey
  ? 'Google sign-in is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the environment used to build the frontend.'
  : (() => {
      try {
        const projectHost = new URL(supabaseUrl).hostname;
        return projectHost !== `${expectedSupabaseProject}.supabase.co`
          ? `NEXORA is configured for the wrong Supabase project (${projectHost}). Set VITE_SUPABASE_URL to https://${expectedSupabaseProject}.supabase.co.`
          : '';
      } catch {
        return 'VITE_SUPABASE_URL is not a valid Supabase project URL.';
      }
    })();

export const isSupabaseConfigured = !supabaseConfigurationError;

// Supabase client instance (mock safe if env not configured)
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // PKCE is the recommended browser flow. Supabase consumes the `code`
        // callback and stores the session using its persistent browser storage.
        flowType: 'pkce'
      },
      realtime: {
        params: {
          eventsPerSecond: 10
        }
      }
    })
  : null;

const SYNC_TABLE = 'nexora_user_data';
const OWNER_KEY = 'nexora_local_owner';
const SYNC_INTERVAL_MS = 10000;
const LOCAL_DATA_EVENT = 'nexora:account-data-changed';
const ACCOUNT_DATA_RESTORED_EVENT = 'nexora:account-data-restored';

// Keys that belong to this browser or contain credentials must never enter account cloud sync.
const DEVICE_ONLY_KEYS = new Set([
  'nexora_custom_key',
  'nexora_onlyoffice_url',
  'nexora_focus_timer_active',
  'nexora_engagement_tab_lease'
]);
const CLEAR_ON_ACCOUNT_SWITCH = new Set([
  'nexora_custom_key', 'nexora_focus_timer_active', 'nexora_engagement_tab_lease'
]);

function sanitizeAccountData(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key, item]) => key.startsWith('nexora_') && key !== OWNER_KEY && !DEVICE_ONLY_KEYS.has(key) && typeof item === 'string')) as Record<string, string>;
}

function readLocalAccountData(): Record<string, string> {
  const payload: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith('nexora_') || key === OWNER_KEY || DEVICE_ONLY_KEYS.has(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) payload[key] = value;
  }
  return payload;
}

function serializePayload(payload: Record<string, string>): string {
  return JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))));
}

/** Clear private account data from this browser after logout or session expiry. */
export function clearSignedInAccountData(): void {
  if (!localStorage.getItem(OWNER_KEY)) return;
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .filter((key): key is string => Boolean(key));
  for (const key of keys) {
    if (key.startsWith('nexora_') && key !== OWNER_KEY && (!DEVICE_ONLY_KEYS.has(key) || CLEAR_ON_ACCOUNT_SWITCH.has(key))) {
      localStorage.removeItem(key);
    }
  }
  localStorage.removeItem(OWNER_KEY);
  window.dispatchEvent(new Event(ACCOUNT_DATA_RESTORED_EVENT));
}

function applyRemoteAccountData(payload: Record<string, string>): boolean {
  payload = sanitizeAccountData(payload);
  const before = readLocalAccountData();
  for (const key of Object.keys(before)) {
    if (!(key in payload)) localStorage.removeItem(key);
  }
  for (const [key, value] of Object.entries(payload)) {
    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
  }
  const changed = serializePayload(before) !== serializePayload(payload);
  if (changed) window.dispatchEvent(new Event(ACCOUNT_DATA_RESTORED_EVENT));
  return changed;
}

/** Restore a user's browser data on sign-in, or seed their cloud row on first use. */
export async function syncAccountData(userId: string): Promise<boolean> {
  if (!supabase) return false;
  const owner = localStorage.getItem(OWNER_KEY);
  const localProfileText = localStorage.getItem('nexora_user_profile');
  let guestProfileText: string | null = null;
  try {
    if (localProfileText && JSON.parse(localProfileText)?.id === 'guest') guestProfileText = localProfileText;
  } catch { /* Ignore an invalid cached profile. */ }
  const { data, error } = await supabase
    .from(SYNC_TABLE)
    .select('payload, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;

  // Do not discard the previous browser account until the network read succeeds.
  if (owner && owner !== userId) {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => Boolean(key));
    for (const key of keys) {
      if (key.startsWith('nexora_') && key !== OWNER_KEY && (!DEVICE_ONLY_KEYS.has(key) || CLEAR_ON_ACCOUNT_SWITCH.has(key))) localStorage.removeItem(key);
    }
  }

  let changed = false;
  if (data?.payload && typeof data.payload === 'object') {
    const payload = sanitizeAccountData(data.payload);
    if (guestProfileText) {
      try {
        const guestProfile = JSON.parse(guestProfileText);
        const savedProfile = payload.nexora_user_profile ? JSON.parse(payload.nexora_user_profile) : {};
        const studentId = typeof guestProfile.studentId === 'string' ? guestProfile.studentId.trim() : '';
        if (guestProfile.id === 'guest' && /^\d{2}[0-3]-\d{2}-\d{3}$/.test(studentId) && !savedProfile.studentId) {
          payload.nexora_user_profile = JSON.stringify({ ...savedProfile, id: userId, studentId,
            department: savedProfile.department || guestProfile.department || '',
            batch: savedProfile.batch || guestProfile.batch || '' });
          const { error: mergeError } = await supabase.from(SYNC_TABLE).upsert({
            user_id: userId, payload, updated_at: new Date().toISOString()
          });
          if (mergeError) throw mergeError;
        }
      } catch (error) {
        if (error instanceof SyntaxError) console.warn('Could not merge guest registration details during sign-in.');
        else throw error;
      }
    }
    // A newly signed-in browser restores this account's existing snapshot.
    // Only preserve local state when reactivating the same already-owned browser.
    if (owner === userId) {
      const local = readLocalAccountData();
      const merged = { ...payload, ...local };
      const { error: saveError } = await supabase.from(SYNC_TABLE).upsert({
        user_id: userId, payload: merged, updated_at: new Date().toISOString()
      });
      if (saveError) throw saveError;
      changed = applyRemoteAccountData(merged);
    } else {
      changed = applyRemoteAccountData(payload);
    }
  } else {
    const { error: saveError } = await supabase.from(SYNC_TABLE).upsert({
      user_id: userId,
      payload: readLocalAccountData(),
      updated_at: new Date().toISOString()
    });
    if (saveError) throw saveError;
  }
  localStorage.setItem(OWNER_KEY, userId);
  return changed;
}

/** Force a final account snapshot before signing out to avoid losing recent edits. */
export async function flushAccountData(userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error: authError } = await supabase.auth.getUser();
  if (authError || data.user?.id !== userId) throw new Error('The active Supabase account changed before progress could be saved.');
  if (localStorage.getItem(OWNER_KEY) !== userId) throw new Error('This browser is not currently associated with the signed-in account.');
  const { error } = await supabase.from(SYNC_TABLE).upsert({
    user_id: userId, payload: readLocalAccountData(), updated_at: new Date().toISOString()
  });
  if (error) throw error;
}

/** Keep this account's browser storage in sync with its cloud snapshot. */
export function startAccountDataSync(userId: string, onError?: (error: unknown) => void): () => void {
  if (!supabase) return () => {};
  let stopped = false;
  let busy = false;
  let lastPayload = serializePayload(readLocalAccountData());
  let lastUpdatedAt = '';

  // localStorage does not emit a same-tab `storage` event. Forward NEXORA writes
  // to this account sync loop so profile and progress changes persist promptly.
  const originalSetItem = Storage.prototype.setItem;
  const watchedSetItem: typeof Storage.prototype.setItem = function (this: Storage, key, value) {
    originalSetItem.call(this, key, value);
    if (this === window.localStorage && key.startsWith('nexora_') && key !== OWNER_KEY) {
      window.dispatchEvent(new Event(LOCAL_DATA_EVENT));
    }
  };
  Storage.prototype.setItem = watchedSetItem;

  const initializeSyncState = async () => {
    if (localStorage.getItem(OWNER_KEY) !== userId) return;
    busy = true;
    try {
      const { data, error } = await supabase!.from(SYNC_TABLE).select('payload,updated_at').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      const currentPayload = serializePayload(readLocalAccountData());
      const rawRemoteData = data?.payload && typeof data.payload === 'object' ? data.payload as Record<string, unknown> : {};
      const remotePayload = serializePayload(sanitizeAccountData(rawRemoteData));
      const hasUnsafeRemoteKeys = Object.keys(rawRemoteData).some((key) => DEVICE_ONLY_KEYS.has(key));
      if (!data || hasUnsafeRemoteKeys) {
        const { error: saveError } = await supabase!.from(SYNC_TABLE).upsert({
          user_id: userId, payload: JSON.parse(currentPayload), updated_at: new Date().toISOString()
        });
        if (saveError) throw saveError;
        lastUpdatedAt = new Date().toISOString();
      } else {
        lastUpdatedAt = data.updated_at || '';
      }
      lastPayload = currentPayload;
    } catch (error) { onError?.(error); }
    finally { busy = false; }
  };
  void initializeSyncState();

  const synchronize = async () => {
    if (stopped || busy || localStorage.getItem(OWNER_KEY) !== userId) return;
    busy = true;
    try {
      const { data, error } = await supabase!
        .from(SYNC_TABLE)
        .select('payload, updated_at')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;

      const localData = readLocalAccountData();
      const currentPayload = serializePayload(localData);
      const remoteUpdatedAt = data?.updated_at || '';
      if (remoteUpdatedAt && remoteUpdatedAt !== lastUpdatedAt) {
        // Merge independent key changes from other tabs/devices with this browser's
        // edits. If the same key changed in both places, this active browser wins.
        const baseline = JSON.parse(lastPayload || '{}') as Record<string, string>;
        const remoteData = sanitizeAccountData(data?.payload);
        const mergedData = { ...remoteData };
        const localKeys = new Set([...Object.keys(baseline), ...Object.keys(localData)]);
        for (const key of localKeys) {
          if (localData[key] === baseline[key]) continue;
          if (Object.prototype.hasOwnProperty.call(localData, key)) mergedData[key] = localData[key];
          else delete mergedData[key];
        }
        const remotePayload = serializePayload(remoteData);
        const mergedPayload = serializePayload(mergedData);
        if (mergedPayload !== remotePayload) {
          const { error: saveError } = await supabase!
            .from(SYNC_TABLE)
            .upsert({ user_id: userId, payload: mergedData, updated_at: new Date().toISOString() });
          if (saveError) throw saveError;
          lastUpdatedAt = new Date().toISOString();
        } else {
          lastUpdatedAt = remoteUpdatedAt;
        }
        if (currentPayload !== mergedPayload) applyRemoteAccountData(mergedData);
        lastPayload = mergedPayload;
      } else if (currentPayload !== lastPayload) {
        const { error: saveError } = await supabase!
          .from(SYNC_TABLE)
          .upsert({ user_id: userId, payload: localData, updated_at: new Date().toISOString() });
        if (saveError) throw saveError;
        lastPayload = currentPayload;
        lastUpdatedAt = new Date().toISOString();
      }
    } catch (error) {
      onError?.(error);
    } finally {
      busy = false;
    }
  };

  let localChangeTimer = 0;
  const localChanged = () => {
    if (localChangeTimer) window.clearTimeout(localChangeTimer);
    localChangeTimer = window.setTimeout(() => { void synchronize(); }, 400);
  };
  window.addEventListener(LOCAL_DATA_EVENT, localChanged);

  const timer = window.setInterval(() => { void synchronize(); }, SYNC_INTERVAL_MS);

  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.clearTimeout(localChangeTimer);
    window.removeEventListener(LOCAL_DATA_EVENT, localChanged);
    if (Storage.prototype.setItem === watchedSetItem) Storage.prototype.setItem = originalSetItem;
  };
}

// Active realtime channel registry
const activeChannels: Record<string, RealtimeChannel> = {};

export const realtimeService = {
  /**
   * Subscribe to real-time conversation messages.
   * Uses Supabase Realtime broadcast channels or PostgreSQL change events.
   */
  subscribeToConversation(
    conversationId: string,
    onMessage: (message: MessageItem) => void
  ): () => void {
    if (!supabase) {
      // In local mode without Supabase keys, use browser storage events or simulated peer events
      const handleStorageUpdate = (e: StorageEvent) => {
        if (e.key === 'nexora_messages' && e.newValue) {
          try {
            const all: MessageItem[] = JSON.parse(e.newValue);
            const latest = all.filter((m) => m.conversationId === conversationId).pop();
            if (latest) onMessage(latest);
          } catch {}
        }
      };
      window.addEventListener('storage', handleStorageUpdate);
      return () => window.removeEventListener('storage', handleStorageUpdate);
    }

    const channelName = `conversation:${conversationId}`;
    let channel = activeChannels[channelName];

    if (!channel) {
      channel = supabase.channel(channelName, {
        config: { broadcast: { self: false } }
      });

      // Listen for broadcasted messages
      channel.on('broadcast', { event: 'message:new' }, (payload: any) => {
        if (payload && payload.payload) {
          onMessage(payload.payload as MessageItem);
        }
      });

      // Also listen to database row inserts if table exists
      channel.on(
        'postgres_changes' as any,
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`
        },
        (payload: any) => {
          if (payload && payload.new) {
            onMessage(payload.new as MessageItem);
          }
        }
      );

      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log(`[Supabase Realtime] Subscribed to ${channelName}`);
        }
      });

      activeChannels[channelName] = channel;
    }

    return () => {
      if (activeChannels[channelName]) {
        supabase.removeChannel(activeChannels[channelName]);
        delete activeChannels[channelName];
      }
    };
  },

  /**
   * Broadcast message in real-time across Supabase Realtime channel
   */
  async sendMessage(conversationId: string, message: MessageItem): Promise<void> {
    if (!supabase) return;

    const channelName = `conversation:${conversationId}`;
    let channel = activeChannels[channelName];

    if (!channel) {
      channel = supabase.channel(channelName);
      await channel.subscribe();
      activeChannels[channelName] = channel;
    }

    await channel.send({
      type: 'broadcast',
      event: 'message:new',
      payload: message
    });
  }
};
