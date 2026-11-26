import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { ChessMoveError, validateAndApplyChessMove } from '../src/server/chessRules';
import { orientChessBoard, squareAtDisplayCoordinate } from '../src/services/chessPresentation';

const game = {
  id: 'game-1', host_id: 'white-user', guest_id: 'black-user', status: 'active',
  fen: new Chess().fen(), pgn: '', turn: 'w' as const, revision: 7
};

test('authoritative move accepts legal move and advances one revision', () => {
  const next = validateAndApplyChessMove(game, 'white-user', { from: 'e2', to: 'e4' });
  assert.equal(next.turn, 'b');
  assert.equal(next.expectedRevision, 7);
  assert.equal(next.move.san, 'e4');
  assert.equal(new Chess(next.fen).turn(), 'b');
  assert.equal(next.status, 'active');
});

test('rejects a participant moving out of turn', () => {
  assert.throws(() => validateAndApplyChessMove(game, 'black-user', { from: 'e7', to: 'e5' }),
    (error) => error instanceof ChessMoveError && error.status === 409);
});

test('rejects users outside the game', () => {
  assert.throws(() => validateAndApplyChessMove(game, 'third-user', { from: 'e2', to: 'e4' }),
    (error) => error instanceof ChessMoveError && error.status === 403);
});

test('rejects illegal moves without changing stored game state', () => {
  assert.throws(() => validateAndApplyChessMove(game, 'white-user', { from: 'e2', to: 'e5' }),
    (error) => error instanceof ChessMoveError && error.status === 400);
  assert.equal(game.fen, new Chess().fen());
  assert.equal(game.revision, 7);
});

test('rejects moves after completion', () => {
  assert.throws(() => validateAndApplyChessMove({ ...game, status: 'finished' }, 'white-user', { from: 'e2', to: 'e4' }),
    (error) => error instanceof ChessMoveError && error.status === 409);
});

test('black online perspective rotates the position and square coordinates together', () => {
  const board = new Chess().board();
  const blackView = orientChessBoard(board, true);
  assert.equal(blackView[0][0]?.square, 'h1');
  assert.equal(blackView[7][0]?.square, 'h8');
  assert.equal(squareAtDisplayCoordinate(0, 0, true), 'h1');
  assert.equal(squareAtDisplayCoordinate(7, 7, true), 'a8');
  assert.equal(squareAtDisplayCoordinate(0, 0, false), 'a8');
});
