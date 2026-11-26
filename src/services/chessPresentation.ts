import type { Square } from 'chess.js';

export function orientChessBoard<T>(board: T[][], flip: boolean): T[][] {
  return flip ? [...board].reverse().map((row) => [...row].reverse()) : board;
}

export function squareAtDisplayCoordinate(row: number, column: number, flip: boolean): Square {
  const fileIndex = flip ? 7 - column : column;
  const rank = flip ? row + 1 : 8 - row;
  return `${String.fromCharCode(97 + fileIndex)}${rank}` as Square;
}
