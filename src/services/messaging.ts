import { Conversation, MessageItem, UserProfile } from '../types';
import { supabase } from './supabase';

export interface DiscoveredStudent { userId: string; displayName: string }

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

const toMessage = (row: any, senderName = 'Student'): MessageItem => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderId: row.sender_id,
  senderName,
  content: row.content,
  timestamp: row.created_at,
  isRead: false
});

export const messagingService = {
  async publishMyProfile(profile: UserProfile): Promise<void> {
    const client = requireSupabase();
    const userId = await authUserId();
    if (profile.id !== userId) throw new Error('The signed-in account does not match the active profile.');
    const displayName = profile.displayName.trim().slice(0, 100);
    if (!displayName || displayName.toLowerCase() === 'guest student') throw new Error('Set your real display name before using Messages.');
    const { error } = await client.from('nexora_messaging_profiles').upsert({ user_id: userId, display_name: displayName, updated_at: new Date().toISOString() });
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
      return (data || []).map((row: any) => ({ userId: row.user_id, displayName: row.display_name }));
    }
    if (normalized.length < 2) return [];
    const { data, error } = await client.from('nexora_messaging_profiles').select('user_id,display_name')
      .ilike('display_name', `%${normalized.replace(/[%_]/g, '')}%`).neq('user_id', userId)
      .order('display_name').limit(20);
    if (error) throw error;
    return (data || []).map((row: any) => ({ userId: row.user_id, displayName: row.display_name }));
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
      const { data: profiles, error: profileError } = otherIds.length
        ? await client.from('nexora_messaging_profiles').select('user_id,display_name').in('user_id', otherIds)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const names = (profiles || []).map((row: any) => row.display_name).filter(Boolean);
      const latestMessage = latest as any;
      return {
        id: conversation.id,
        participantId: otherIds.join(','),
        participantName: conversation.title || names.join(', ') || 'Conversation',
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
    const { data: profiles, error: profileError } = senderIds.length
      ? await client.from('nexora_messaging_profiles').select('user_id,display_name').in('user_id', senderIds)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const names = new Map((profiles || []).map((row: any) => [row.user_id, row.display_name]));
    return rows.map((row: any) => toMessage(row, names.get(row.sender_id) || 'Student'));
  },

  async sendMessage(conversationId: string, content: string): Promise<MessageItem> {
    const client = requireSupabase();
    const userId = await authUserId();
    const safeContent = content.trim();
    if (!safeContent || safeContent.length > 5000) throw new Error('Messages must be between 1 and 5,000 characters.');
    const { data, error } = await client.from('nexora_messages').insert({ conversation_id: conversationId, sender_id: userId, content: safeContent, message_type: 'text' })
      .select('id,conversation_id,sender_id,content,created_at').single();
    if (error) throw error;
    const { data: profile } = await client.from('nexora_messaging_profiles').select('display_name').eq('user_id', userId).maybeSingle();
    return toMessage(data, profile?.display_name || 'Student');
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
        const { data } = await client.from('nexora_messaging_profiles').select('display_name').eq('user_id', row.sender_id).maybeSingle();
        onInsert(toMessage(row, data?.display_name || 'Student'));
      }).subscribe();
    return () => { void client.removeChannel(channel); };
  }
};
