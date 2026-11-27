import { Conversation, MessageItem, UserProfile } from '../types';
import { supabase } from './supabase';

export interface DiscoveredStudent { userId: string; displayName: string; avatarUrl?: string }
export interface DirectoryStudent extends DiscoveredStudent { registrationId: string; department: string; semester: string; university: string; email: string }
export interface StudentDirectoryPreferences {
  avatarVisible: boolean;
  fullNameVisible: boolean;
  registrationIdVisible: boolean;
  departmentVisible: boolean;
  semesterVisible: boolean;
  universityVisible: boolean;
}

function requireSupabase() {
  if (!supabase) throw new Error('Messaging needs the Supabase project configured.');
  return supabase;
}

function supabaseErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const detail = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [detail.message, detail.details, detail.hint]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0);
    if (parts.length) return parts.join(' — ');
    if (typeof detail.code === 'string') return `Supabase error ${detail.code}.`;
  }
  return error instanceof Error ? error.message : 'An unexpected error occurred.';
}

async function authUserId(): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error('Sign in to use Messages.');
  return data.user.id;
}

const toMessage = (row: any, senderName = 'Student', senderAvatar = ''): MessageItem => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderId: row.sender_id,
  senderName,
  senderAvatar,
  content: row.content,
  timestamp: row.created_at,
  isRead: false
});

export const messagingService = {
  async getMyDirectoryPreferences(): Promise<StudentDirectoryPreferences> {
    const client = requireSupabase();
    return directoryRequest<StudentDirectoryPreferences>('/preferences');
  },

  async setMyDirectoryPreferences(preferences: StudentDirectoryPreferences): Promise<void> {
    await directoryRequest('/preferences', { method: 'PUT', body: JSON.stringify({ preferences }) });
  },

  async publishMyDirectoryProfile(profile: UserProfile): Promise<void> {
    const client = requireSupabase();
    const userId = await authUserId();
    if (profile.id !== userId) throw new Error('The signed-in account does not match the active profile.');
    const user = await client.auth.getUser();
    const { error } = await client.from('nexora_messaging_profiles').upsert({
      user_id: userId,
      display_name: profile.displayName.trim().slice(0, 100),
      avatar_url: profile.avatarUrl || user.data.user?.user_metadata?.avatar_url || user.data.user?.user_metadata?.picture || null
    });
    if (error) {
      if (error.code === 'PGRST204' || /avatar_url|column/i.test(error.message || '')) throw new Error('Student directory profile setup is required. Apply the messaging profile migrations first.');
      throw new Error(supabaseErrorMessage(error));
    }
  },

  async searchStudentDirectory(query: string, offset = 0, limit = 24): Promise<DirectoryStudent[]> {
    const normalized = query.trim();
    if (normalized && normalized.length < 2) return [];
    const result = await directoryRequest<{ students: any[] }>('', { query: { q: normalized, offset: String(offset), limit: String(limit) } });
    return (result.students || []).map((row: any) => ({
      userId: String(row.user_id),
      displayName: String(row.full_name || ''),
      avatarUrl: String(row.profile_image || ''),
      registrationId: String(row.registration_id || ''),
      department: String(row.department || ''),
      semester: String(row.semester || ''),
      university: String(row.university || ''),
      email: String(row.gmail_address || '')
    }));
  },

  async publishMyProfile(profile: UserProfile): Promise<void> {
    const client = requireSupabase();
    const userId = await authUserId();
    if (profile.id !== userId) throw new Error('The signed-in account does not match the active profile.');
    const displayName = profile.displayName.trim().slice(0, 100);
    if (!displayName || displayName.toLowerCase() === 'guest student') throw new Error('Set your real display name before using Messages.');
    let { error } = await client.from('nexora_messaging_profiles').upsert({ user_id: userId, display_name: displayName, avatar_url: profile.avatarUrl || null, updated_at: new Date().toISOString() });
    if (error && /avatar_url|column/i.test(error.message || '')) {
      const fallback = await client.from('nexora_messaging_profiles').upsert({ user_id: userId, display_name: displayName, updated_at: new Date().toISOString() });
      error = fallback.error;
    }
    if (error) throw error;
  },

  async findStudents(query: string): Promise<DiscoveredStudent[]> {
    const client = requireSupabase();
    const userId = await authUserId();
    const normalized = query.trim();
    if (normalized.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Enter a complete email address to search.');
      const { data, error } = await client.rpc('nexora_find_student_by_email', { search_email: normalized });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('Email search needs its Supabase setup. Run SUPABASE_FRIEND_EMAIL_SEARCH.sql in the SQL Editor.');
        }
        throw error;
      }
      const students = data || [];
      const missingAvatars = students.filter((row: any) => !row.avatar_url).map((row: any) => row.user_id);
      let avatarRows: any[] = [];
      if (missingAvatars.length) {
        const profiles = await client.from('nexora_messaging_profiles').select('user_id,avatar_url').in('user_id', missingAvatars);
        if (!profiles.error) avatarRows = profiles.data || [];
      }
      const avatarById = new Map(avatarRows.map((row: any) => [row.user_id, row.avatar_url || '']));
      return students.map((row: any) => ({ userId: row.user_id, displayName: row.display_name, avatarUrl: row.avatar_url || avatarById.get(row.user_id) || '' }));
    }
    if (normalized.length < 2) return [];
    let { data, error }: { data: any[] | null; error: any } = await client.from('nexora_messaging_profiles').select('user_id,display_name,avatar_url')
      .ilike('display_name', `%${normalized.replace(/[%_]/g, '')}%`).neq('user_id', userId)
      .order('display_name').limit(20);
    if (error && /avatar_url|column/i.test(error.message || '')) ({ data, error } = await client.from('nexora_messaging_profiles').select('user_id,display_name').ilike('display_name', `%${normalized.replace(/[%_]/g, '')}%`).neq('user_id', userId).order('display_name').limit(20));
    if (error) throw error;
    return (data || []).map((row: any) => ({ userId: row.user_id, displayName: row.display_name, avatarUrl: row.avatar_url || '' }));
  },

  async startDirectConversation(targetUserId: string): Promise<string> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('nexora_start_direct_conversation', { target_user_id: targetUserId });
    if (error) {
      if (error.message?.includes('has not enabled Messages')) {
        throw new Error('Run SUPABASE_FRIEND_EMAIL_SEARCH.sql in the Supabase SQL Editor so verified students can be contacted before opening Messages.');
      }
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('The updated chat setup is missing. Run the full SUPABASE_FRIEND_EMAIL_SEARCH.sql file in a new Supabase query, then wait a few seconds and refresh NEXORA.');
      }
      throw new Error(`Could not start chat: ${supabaseErrorMessage(error)}`);
    }
    if (typeof data !== 'string' || !data) throw new Error('Supabase did not return a conversation ID. Run the friend email search setup SQL again.');
    return data as string;
  },

  async listConversations(): Promise<Conversation[]> {
    const client = requireSupabase();
    const userId = await authUserId();
    const { data: memberships, error: membershipError } = await client.from('nexora_conversation_participants')
      .select('conversation_id,last_read_at').eq('user_id', userId).eq('is_archived', false);
    if (membershipError) throw membershipError;
    if (!memberships?.length) return [];
    const conversationIds = memberships.map((row: any) => row.conversation_id);
    const { data: conversationRows, error: conversationError } = await client.from('nexora_conversations')
      .select('id,updated_at,title').in('id', conversationIds);
    if (conversationError) throw conversationError;
    const results = await Promise.all((conversationRows || []).map(async (conversation: any) => {
      const membership = memberships.find((row: any) => row.conversation_id === conversation.id);
      const [{ data: participants, error: participantError }, { data: latest, error: latestError }, { count, error: unreadError }] = await Promise.all([
        client.from('nexora_conversation_participants').select('user_id').eq('conversation_id', conversation.id),
        client.from('nexora_messages').select('id,content,created_at,sender_id').eq('conversation_id', conversation.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        membership?.last_read_at
          ? client.from('nexora_messages').select('id', { count: 'exact', head: true }).eq('conversation_id', conversation.id).neq('sender_id', userId).gt('created_at', membership.last_read_at).is('deleted_at', null)
          : client.from('nexora_messages').select('id', { count: 'exact', head: true }).eq('conversation_id', conversation.id).neq('sender_id', userId).is('deleted_at', null)
      ]);
      if (participantError) throw participantError;
      if (latestError) throw latestError;
      if (unreadError) throw unreadError;
      const otherIds = (participants || []).map((row: any) => row.user_id).filter((id: string) => id !== userId);
      let profiles: any[] | null = [];
      let profileError: any = null;
      if (otherIds.length) {
        const withAvatars = await client.from('nexora_messaging_profiles').select('user_id,display_name,avatar_url').in('user_id', otherIds);
        profiles = withAvatars.data;
        profileError = withAvatars.error;
        if (profileError && /avatar_url|column/i.test(profileError.message || '')) {
          const fallback = await client.from('nexora_messaging_profiles').select('user_id,display_name').in('user_id', otherIds);
          profiles = fallback.data;
          profileError = fallback.error;
        }
      }
      if (profileError) throw profileError;
      const names = (profiles || []).map((row: any) => row.display_name).filter(Boolean);
      const latestMessage = latest as any;
      return {
        id: conversation.id,
        participantId: otherIds.join(','),
        participantName: conversation.title || names.join(', ') || 'Conversation',
        participantAvatar: profiles?.[0]?.avatar_url || '',
        participantAvatars: (profiles || []).map((row: any) => row.avatar_url || '').filter(Boolean),
        lastMessage: latestMessage?.content || '',
        lastTimestamp: latestMessage?.created_at || conversation.updated_at,
        unreadCount: count || 0,
        isOnline: false
      } satisfies Conversation;
    }));
    return results.sort((a, b) => Date.parse(b.lastTimestamp) - Date.parse(a.lastTimestamp));
  },

  async listMessages(conversationId: string, limit = 50): Promise<MessageItem[]> {
    const client = requireSupabase();
    await authUserId();
    const { data, error } = await client.from('nexora_messages').select('id,conversation_id,sender_id,content,created_at')
      .eq('conversation_id', conversationId).is('deleted_at', null).order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    const rows = (data || []).reverse();
    const senderIds = Array.from(new Set(rows.map((row: any) => row.sender_id)));
    let { data: profiles, error: profileError }: { data: any[] | null; error: any } = senderIds.length
      ? await client.from('nexora_messaging_profiles').select('user_id,display_name,avatar_url').in('user_id', senderIds)
      : { data: [], error: null };
    if (profileError && /avatar_url|column/i.test(profileError.message || '')) ({ data: profiles, error: profileError } = await client.from('nexora_messaging_profiles').select('user_id,display_name').in('user_id', senderIds));
    if (profileError) throw profileError;
    const names = new Map((profiles || []).map((row: any) => [row.user_id, row.display_name]));
    const avatars = new Map((profiles || []).map((row: any) => [row.user_id, row.avatar_url || '']));
    return rows.map((row: any) => toMessage(row, names.get(row.sender_id) || 'Student', avatars.get(row.sender_id) || ''));
  },

  async sendMessage(conversationId: string, content: string): Promise<MessageItem> {
    const client = requireSupabase();
    const userId = await authUserId();
    const safeContent = content.trim();
    if (!safeContent || safeContent.length > 5000) throw new Error('Messages must be between 1 and 5,000 characters.');
    const { data, error } = await client.from('nexora_messages').insert({ conversation_id: conversationId, sender_id: userId, content: safeContent, message_type: 'text' })
      .select('id,conversation_id,sender_id,content,created_at').single();
    if (error) throw error;
    let { data: profile, error: profileError } = await client.from('nexora_messaging_profiles').select('display_name,avatar_url').eq('user_id', userId).maybeSingle();
    if (profileError && /avatar_url|column/i.test(profileError.message || '')) ({ data: profile, error: profileError } = await client.from('nexora_messaging_profiles').select('display_name').eq('user_id', userId).maybeSingle());
    return toMessage(data, profile?.display_name || 'Student', profile?.avatar_url || '');
  },

  async markRead(conversationId: string): Promise<void> {
    const client = requireSupabase();
    const userId = await authUserId();
    const { error } = await client.from('nexora_conversation_participants').update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId).eq('user_id', userId);
    if (error) throw error;
  },

  subscribe(conversationId: string, onInsert: (message: MessageItem) => void) {
    const client = requireSupabase();
    const channel = client.channel(`nexora-message-${conversationId}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'nexora_messages', filter: `conversation_id=eq.${conversationId}` }, async (payload: any) => {
        const row = payload.new;
        let { data, error } = await client.from('nexora_messaging_profiles').select('display_name,avatar_url').eq('user_id', row.sender_id).maybeSingle();
        if (error && /avatar_url|column/i.test(error.message || '')) ({ data, error } = await client.from('nexora_messaging_profiles').select('display_name').eq('user_id', row.sender_id).maybeSingle());
        onInsert(toMessage(row, data?.display_name || 'Student', data?.avatar_url || ''));
      }).subscribe();
    return () => { void client.removeChannel(channel); };
  }
};

async function directoryRequest<T>(path: string, init: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
  const client = requireSupabase();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (sessionError || !token) throw new Error('Sign in to use the student directory.');
  const query = init.query ? `?${new URLSearchParams(init.query)}` : '';
  const response = await fetch(`/api/student-directory${path}${query}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Could not connect to the student directory.');
  return (body.preferences ?? body) as T;
}
