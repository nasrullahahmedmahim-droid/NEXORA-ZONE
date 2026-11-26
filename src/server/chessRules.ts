import { Chess } from 'chess.js';

export interface AuthoritativeChessGame {
  id: string; host_id: string; guest_id: string | null; status: string; fen: string;
  pgn: string; turn: 'w' | 'b'; revision: number;
}

export class ChessMoveError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export function validateAndApplyChessMove(
  game: AuthoritativeChessGame,
  userId: string,
  input: { from?: string; to?: string; promotion?: string }
) {
  if (game.host_id !== userId && game.guest_id !== userId) throw new ChessMoveError('You are not a player in this chess game.', 403);
  if (game.status !== 'active') throw new ChessMoveError('This chess game is not active.', 409);
  const playerColor = game.host_id === userId ? 'w' : 'b';
  if (game.turn !== playerColor) throw new ChessMoveError('It is the other player’s turn.', 409);
  if (typeof input.from !== 'string' || typeof input.to !== 'string') throw new ChessMoveError('Choose a valid chess move.', 400);
  let chess: Chess;
  try { chess = new Chess(game.fen); }
  catch { throw new ChessMoveError('The saved chess position is invalid. The game needs repair.', 500); }
  let move;
  try { move = chess.move({ from: input.from, to: input.to, promotion: input.promotion || 'q' }); }
  catch { throw new ChessMoveError('That move is not legal.', 400); }
  const winnerId = chess.isCheckmate() ? (move.color === 'w' ? game.host_id : game.guest_id) : null;
  return {
    fen: chess.fen(), pgn: chess.pgn(), turn: chess.turn(),
    status: chess.isGameOver() ? 'finished' : 'active', winnerId,
    move: { san: move.san, from: move.from, to: move.to }, expectedRevision: game.revision
  };
}
