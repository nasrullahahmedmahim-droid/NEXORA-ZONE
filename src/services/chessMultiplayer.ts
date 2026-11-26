import { supabase } from './supabase';
import { apiService } from './api';

export interface FriendChessGame {
  id: string;
  host_id: string;
  guest_id: string;
  status: 'invited' | 'active' | 'declined' | 'finished';
  time_control_seconds?: number;
  white_time_ms?: number;
  black_time_ms?: number;
  clock_started_at?: string | null;
  fen: string;
  pgn: string;
  turn: 'w' | 'b';
  winner_id: string | null;
  created_at: string;
  updated_at: string;
}

function client() {
  if (!supabase) throw new Error('Sign in to play chess with friends.');
  return supabase;
}

export const chessMultiplayer = {
  async listMyGames(userId: string): Promise<FriendChessGame[]> {
    const { data, error } = await client().from('nexora_chess_games').select('*')
      .or(`host_id.eq.${userId},guest_id.eq.${userId}`).order('updated_at', { ascending: false }).limit(50);
    if (error) throw error;
    return (data || []) as FriendChessGame[];
  },
  async invite(friendId: string, timeControlSeconds = 0): Promise<FriendChessGame> {
    const db = client();
    const { data: auth, error: authError } = await db.auth.getUser();
    if (authError || !auth.user) throw new Error('Sign in to challenge a friend.');
    const milliseconds = Math.max(0, timeControlSeconds) * 1000;
    let { data, error } = await db.from('nexora_chess_games').insert({ host_id: auth.user.id, guest_id: friendId, time_control_seconds: timeControlSeconds, white_time_ms: milliseconds, black_time_ms: milliseconds })
      .select('*').single();
    if (error && /time_control_seconds|white_time_ms|black_time_ms|column/i.test(error.message || '')) {
      const fallback = await db.from('nexora_chess_games').insert({ host_id: auth.user.id, guest_id: friendId }).select('*').single();
      data = fallback.data; error = fallback.error;
    }
    if (error) throw error;
    return data as FriendChessGame;
  },
  async update(gameId: string, patch: Partial<Pick<FriendChessGame, 'status' | 'fen' | 'pgn' | 'turn' | 'winner_id'>>): Promise<void> {
    if (patch.status !== 'active' && patch.status !== 'declined') throw new Error('Chess game state can only be updated by a validated server move.');
    await apiService.respondToChessChallenge(gameId, patch.status === 'active');
  },
  async move(gameId: string, from: string, to: string, promotion = 'q'): Promise<FriendChessGame> {
    return apiService.sendFriendChessMove(gameId, from, to, promotion) as Promise<FriendChessGame>;
  },
  subscribe(userId: string, onChange: () => void) {
    const channel = client().channel(`nexora-chess-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'nexora_chess_games', filter: `host_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'nexora_chess_games', filter: `guest_id=eq.${userId}` }, onChange)
      .subscribe();
    return () => { void client().removeChannel(channel); };
  }
};
