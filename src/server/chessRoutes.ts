import express, { type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { ChessMoveError, validateAndApplyChessMove } from './chessRules';

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const router = express.Router();

type GameRow = {
  id: string; host_id: string; guest_id: string | null; status: string; fen: string;
  pgn: string; turn: 'w' | 'b'; winner_id: string | null; room_code: string | null;
  revision: number; updated_at: string;
};

async function authenticatedUser(req: Request): Promise<{ id: string } | null> {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !url || !anonKey) return null;
  const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const user: any = await response.json().catch(() => null);
  return user?.id ? { id: user.id } : null;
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

function isParticipant(game: GameRow, userId: string) {
  return game.host_id === userId || game.guest_id === userId;
}

router.post('/rooms', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to create a chess room.' });
    const code = randomBytes(5).toString('hex').toUpperCase();
    const rows = await db('nexora_chess_games', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ host_id: user.id, guest_id: null, status: 'invited', room_code: code, revision: 0 })
    });
    if (!rows?.[0]) return res.status(503).json({ error: 'Chess room could not be saved.' });
    return res.status(201).json({ room: rows[0] });
  } catch (error) { return errorResponse(res, error, 'Chess room could not be created.'); }
});

router.post('/rooms/join', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to join a chess room.' });
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!/^[A-F0-9]{10}$/.test(code)) return res.status(400).json({ error: 'Enter a valid room code.' });
    const rows = await db(`nexora_chess_games?room_code=eq.${encodeURIComponent(code)}&guest_id=is.null&status=eq.invited&select=*&limit=1`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ guest_id: user.id, status: 'active', updated_at: new Date().toISOString() })
    });
    if (rows?.[0]) return res.json({ room: rows[0] });
    const existing = await db(`nexora_chess_games?room_code=eq.${encodeURIComponent(code)}&select=*&limit=1`);
    const room = existing?.[0] as GameRow | undefined;
    if (room && room.guest_id === user.id) return res.json({ room });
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
    return res.json({ room: game });
  } catch (error) { return errorResponse(res, error, 'Chess game could not be retrieved.'); }
});

router.post('/games/:id/respond', async (req, res) => {
  try {
    const user = await authenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to respond to this chess challenge.' });
    const accept = req.body?.accept === true;
    const rows = await db(`nexora_chess_games?id=eq.${encodeURIComponent(String(req.params.id))}&guest_id=eq.${encodeURIComponent(user.id)}&status=eq.invited&select=*`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: accept ? 'active' : 'declined', updated_at: new Date().toISOString() })
    });
    if (!rows?.[0]) return res.status(409).json({ error: 'This challenge is no longer awaiting your response.' });
    return res.json({ game: rows[0] });
  } catch (error) { return errorResponse(res, error, 'Chess challenge could not be updated.'); }
});

async function applyMove(game: GameRow | null, userId: string, body: any, res: Response) {
  if (!game) return res.status(404).json({ error: 'Chess game was not found.' });
  let next;
  try { next = validateAndApplyChessMove(game, userId, body || {}); }
  catch (error) {
    if (error instanceof ChessMoveError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  const saved = await db('rpc/apply_nexora_chess_move', {
    method: 'POST',
    body: JSON.stringify({
      p_game_id: game.id, p_actor_id: userId, p_expected_revision: next.expectedRevision,
      p_fen: next.fen, p_pgn: next.pgn, p_turn: next.turn, p_status: next.status, p_winner_id: next.winnerId
    })
  });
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
