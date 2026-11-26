import express, { type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { ChessMoveError, validateAndApplyChessMove } from './chessRules';

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const router = express.Router();
type ChessUser = { id: string; displayName: string };

type GameRow = {
  id: string; host_id: string; guest_id: string | null; status: string; fen: string;
  pgn: string; turn: 'w' | 'b'; winner_id: string | null; room_code: string | null;
  revision: number; updated_at: string;
  time_control_seconds?: number; white_time_ms?: number; black_time_ms?: number; clock_started_at?: string | null;
};

async function authenticatedUser(req: Request): Promise<ChessUser | null> {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !url || !anonKey) return null;
  const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const user: any = await response.json().catch(() => null);
  return user?.id ? {
    id: user.id,
    displayName: String(user.user_metadata?.display_name || user.user_metadata?.full_name || user.user_metadata?.name || 'Player').slice(0, 80)
  } : null;
}

async function db(path: string, init: RequestInit = {}): Promise<any> {
  if (!url || !serviceKey) throw new Error('Chess database access is not configured on this server.');
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', ...init.headers }
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    const error = new Error(`Chess storage failed (${response.status})${detail ? `: ${detail}` : ''}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json().catch(() => null);
}

function errorResponse(res: Response, error: any, fallback: string) {
  return res.status(error?.status || 503).json({ error: error?.message || fallback });
}

async function getGame(id: string): Promise<GameRow | null> {
  const rows = await db(`nexora_chess_games?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
  return rows?.[0] || null;
}

async function withPlayerNames(game: GameRow, currentUser: ChessUser) {
  const ids = [game.host_id, game.guest_id].filter((id): id is string => Boolean(id));
  let profiles = await db(`nexora_messaging_profiles?user_id=in.(${ids.join(',')})&select=user_id,display_name,avatar_url`).catch(() => null);
  if (!profiles) profiles = await db(`nexora_messaging_profiles?user_id=in.(${ids.join(',')})&select=user_id,display_name`).catch(() => []);
  const names = new Map((profiles || []).map((profile: any) => [profile.user_id, String(profile.display_name || '').trim()]));
  if (!names.get(currentUser.id)) names.set(currentUser.id, currentUser.displayName);
  return {
    ...game,
    hostName: names.get(game.host_id) || 'White player',
    guestName: game.guest_id ? names.get(game.guest_id) || 'Black player' : null
    ,hostAvatar: profiles.find((profile: any) => profile.user_id === game.host_id)?.avatar_url || null
    ,guestAvatar: game.guest_id ? profiles.find((profile: any) => profile.user_id === game.guest_id)?.avatar_url || null : null
  };
}

function currentClock(game: GameRow) {
  const white = Number(game.white_time_ms || 0);
  const black = Number(game.black_time_ms || 0);
  if (!game.time_control_seconds || game.status !== 'active' || !game.clock_started_at) return { whiteTimeMs: white, blackTimeMs: black };
  const elapsed = Math.max(0, Date.now() - Date.parse(game.clock_started_at));
  return game.turn === 'w'
    ? { whiteTimeMs: Math.max(0, white - elapsed), blackTimeMs: black }
    : { whiteTimeMs: white, blackTimeMs: Math.max(0, black - elapsed) };
}

function isParticipant(game: GameRow, userId: string) {
  return game.host_id === userId || game.guest_id === userId;
}

router.post('/rooms', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to create a chess room.' });
    const code = randomBytes(5).toString('hex').toUpperCase();
    const timeControlSeconds = [0, 180, 300, 600].includes(Number(req.body?.timeControlSeconds)) ? Number(req.body?.timeControlSeconds) : 0;
    const milliseconds = timeControlSeconds * 1000;
    let rows;
    try {
      rows = await db('nexora_chess_games', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ host_id: user.id, guest_id: null, status: 'invited', room_code: code, revision: 0, time_control_seconds: timeControlSeconds, white_time_ms: milliseconds, black_time_ms: milliseconds }) });
    } catch (error: any) {
      if (!/time_control_seconds|white_time_ms|black_time_ms|column/i.test(error?.message || '')) throw error;
      rows = await db('nexora_chess_games', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ host_id: user.id, guest_id: null, status: 'invited', room_code: code, revision: 0 }) });
    }
    if (!rows?.[0]) return res.status(503).json({ error: 'Chess room could not be saved.' });
    return res.status(201).json({ room: await withPlayerNames(rows[0], user) });
  } catch (error) { return errorResponse(res, error, 'Chess room could not be created.'); }
});

router.post('/rooms/join', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to join a chess room.' });
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!/^[A-F0-9]{10}$/.test(code)) return res.status(400).json({ error: 'Enter a valid room code.' });
    const roomFilter = `nexora_chess_games?room_code=eq.${encodeURIComponent(code)}&guest_id=is.null&status=eq.invited&select=*&limit=1`;
    let rows;
    try { rows = await db(roomFilter, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ guest_id: user.id, status: 'active', clock_started_at: new Date().toISOString(), updated_at: new Date().toISOString() }) }); }
    catch (error: any) {
      if (!/clock_started_at|column/i.test(error?.message || '')) throw error;
      rows = await db(roomFilter, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ guest_id: user.id, status: 'active', updated_at: new Date().toISOString() }) });
    }
    if (rows?.[0]) return res.json({ room: { ...await withPlayerNames(rows[0], user), ...currentClock(rows[0]) } });
    const existing = await db(`nexora_chess_games?room_code=eq.${encodeURIComponent(code)}&select=*&limit=1`);
    const room = existing?.[0] as GameRow | undefined;
    if (room && room.guest_id === user.id) return res.json({ room: { ...await withPlayerNames(room, user), ...currentClock(room) } });
    if (room) return res.status(409).json({ error: 'This room is already occupied or closed.' });
    return res.status(404).json({ error: 'Chess room was not found.' });
  } catch (error) { return errorResponse(res, error, 'Chess room could not be joined.'); }
});

router.get('/rooms/:code', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to retrieve this chess game.' });
    const rows = await db(`nexora_chess_games?room_code=eq.${encodeURIComponent(String(req.params.code).toUpperCase())}&select=*&limit=1`);
    const game = rows?.[0] as GameRow | undefined;
    if (!game) return res.status(404).json({ error: 'Chess room was not found.' });
    if (!isParticipant(game, user.id)) return res.status(403).json({ error: 'You are not a player in this chess room.' });
    return res.json({ room: { ...await withPlayerNames(game, user), ...currentClock(game) } });
  } catch (error) { return errorResponse(res, error, 'Chess game could not be retrieved.'); }
});

router.post('/games/:id/respond', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to respond to this chess challenge.' });
    const accept = req.body?.accept === true;
    const challengeFilter = `nexora_chess_games?id=eq.${encodeURIComponent(String(req.params.id))}&guest_id=eq.${encodeURIComponent(user.id)}&status=eq.invited&select=*`;
    let rows;
    try { rows = await db(challengeFilter, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: accept ? 'active' : 'declined', clock_started_at: accept ? new Date().toISOString() : null, updated_at: new Date().toISOString() }) }); }
    catch (error: any) {
      if (!/clock_started_at|column/i.test(error?.message || '')) throw error;
      rows = await db(challengeFilter, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: accept ? 'active' : 'declined', updated_at: new Date().toISOString() }) });
    }
    if (!rows?.[0]) return res.status(409).json({ error: 'This challenge is no longer awaiting your response.' });
    return res.json({ game: rows[0] });
  } catch (error) { return errorResponse(res, error, 'Chess challenge could not be updated.'); }
});

async function applyMove(game: GameRow | null, userId: string, body: any, res: Response) {
  if (!game) return res.status(404).json({ error: 'Chess game was not found.' });
  const clock = currentClock(game);
  if (game.time_control_seconds && (game.turn === 'w' ? clock.whiteTimeMs : clock.blackTimeMs) <= 0) {
    const winnerId = game.turn === 'w' ? game.guest_id : game.host_id;
    const expired = await db(`nexora_chess_games?id=eq.${encodeURIComponent(game.id)}&revision=eq.${game.revision}&status=eq.active`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'finished', winner_id: winnerId, updated_at: new Date().toISOString() })
    });
    if (expired?.[0]) return res.status(409).json({ error: 'Your clock ran out. The match is finished.' });
    return res.status(409).json({ error: 'The game updated while the clock expired. Refresh the match.' });
  }
  let next;
  try { next = validateAndApplyChessMove(game, userId, body || {}); }
  catch (error) {
    if (error instanceof ChessMoveError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  const movePayload = {
      p_game_id: game.id, p_actor_id: userId, p_expected_revision: next.expectedRevision,
      p_fen: next.fen, p_pgn: next.pgn, p_turn: next.turn, p_status: next.status, p_winner_id: next.winnerId
      ,p_white_time_ms: game.time_control_seconds ? (game.turn === 'w' ? clock.whiteTimeMs : clock.whiteTimeMs) : game.white_time_ms || 0
      ,p_black_time_ms: game.time_control_seconds ? (game.turn === 'b' ? clock.blackTimeMs : clock.blackTimeMs) : game.black_time_ms || 0
      ,p_clock_started_at: game.time_control_seconds && next.status === 'active' ? new Date().toISOString() : null
  };
  let saved;
  try { saved = await db('rpc/apply_nexora_chess_move', { method: 'POST', body: JSON.stringify(movePayload) }); }
  catch (error: any) {
    if (!/function|schema cache|p_clock_started_at/i.test(error?.message || '')) throw error;
    const { p_white_time_ms, p_black_time_ms, p_clock_started_at, ...legacyPayload } = movePayload;
    saved = await db('rpc/apply_nexora_chess_move', { method: 'POST', body: JSON.stringify(legacyPayload) });
  }
  if (!saved || (Array.isArray(saved) && !saved.length)) return res.status(409).json({ error: 'The game changed before this move was saved. Refresh and retry.' });
  const updated = Array.isArray(saved) ? saved[0] : saved;
  return res.json({ game: updated, move: next.move });
}

router.post('/games/:id/move', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to move in this chess game.' });
    return await applyMove(await getGame(String(req.params.id)), user.id, req.body, res);
  } catch (error) { return errorResponse(res, error, 'Chess move could not be saved.'); }
});

router.post('/rooms/:code/move', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to move in this chess room.' });
    const rows = await db(`nexora_chess_games?room_code=eq.${encodeURIComponent(String(req.params.code).toUpperCase())}&select=*&limit=1`);
    return await applyMove(rows?.[0] || null, user.id, req.body, res);
  } catch (error) { return errorResponse(res, error, 'Chess move could not be saved.'); }
});

export function createChessRouter() { return router; }
