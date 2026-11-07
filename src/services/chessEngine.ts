import { Chess, Square, Move } from 'chess.js';

// Piece values for evaluation
const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000
};

// Positional bonuses for pawns and knights to encourage center control
const PAWN_TABLE = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5,  5, 10, 25, 25, 10,  5,  5,
  0,  0,  0, 20, 20,  0,  0,  0,
  5, -5,-10,  0,  0,-10, -5,  5,
  5, 10, 10,-20,-20, 10, 10,  5,
  0,  0,  0,  0,  0,  0,  0,  0
];

const KNIGHT_TABLE = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50
];

export class TacticalChessAI {
  /**
   * Evaluate board position relative to White:
   * Positive = White advantage, Negative = Black advantage
   */
  static evaluateBoard(game: Chess): number {
    let totalScore = 0;
    const board = game.board();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;

        let pieceScore = PIECE_VALUES[piece.type] || 0;
        const index = r * 8 + c;

        if (piece.type === 'p') {
          pieceScore += piece.color === 'w' ? PAWN_TABLE[index] : PAWN_TABLE[63 - index];
        } else if (piece.type === 'n') {
          pieceScore += piece.color === 'w' ? KNIGHT_TABLE[index] : KNIGHT_TABLE[63 - index];
        }

        totalScore += piece.color === 'w' ? pieceScore : -pieceScore;
      }
    }
    return totalScore;
  }

  /**
   * Minimax search with alpha-beta pruning
   */
  static minimax(
    game: Chess,
    depth: number,
    alpha: number,
    beta: number,
    isMaximizing: boolean
  ): { score: number; bestMove?: Move } {
    if (depth === 0 || game.isGameOver()) {
      if (game.isCheckmate()) {
        return { score: isMaximizing ? -99999 : 99999 };
      }
      if (game.isDraw()) {
        return { score: 0 };
      }
      return { score: this.evaluateBoard(game) };
    }

    const legalMoves = game.moves({ verbose: true });
    // Prioritize captures and checks for sharper search
    legalMoves.sort((a, b) => {
      const aVal = a.captured ? (PIECE_VALUES[a.captured] || 0) : 0;
      const bVal = b.captured ? (PIECE_VALUES[b.captured] || 0) : 0;
      return bVal - aVal;
    });

    let bestMove: Move | undefined = legalMoves[0];

    if (isMaximizing) {
      let maxEval = -Infinity;
      for (const move of legalMoves) {
        game.move(move);
        const evaluation = this.minimax(game, depth - 1, alpha, beta, false).score;
        game.undo();

        if (evaluation > maxEval) {
          maxEval = evaluation;
          bestMove = move;
        }
        alpha = Math.max(alpha, evaluation);
        if (beta <= alpha) break; // Beta cutoff
      }
      return { score: maxEval, bestMove };
    } else {
      let minEval = Infinity;
      for (const move of legalMoves) {
        game.move(move);
        const evaluation = this.minimax(game, depth - 1, alpha, beta, true).score;
        game.undo();

        if (evaluation < minEval) {
          minEval = evaluation;
          bestMove = move;
        }
        beta = Math.min(beta, evaluation);
        if (beta <= alpha) break; // Alpha cutoff
      }
      return { score: minEval, bestMove };
    }
  }

  /**
   * Compute best engine move based on difficulty
   * Level 1: Depth 1 (Fast & casual)
   * Level 2: Depth 2 (Club amateur)
   * Level 3: Depth 3 (Strong tactical)
   */
  static getBestMove(game: Chess, level: number = 2): Move | null {
    const isWhite = game.turn() === 'w';
    const depth = Math.min(Math.max(level, 1), 3);
    const result = this.minimax(game, depth, -Infinity, Infinity, isWhite);
    return result.bestMove || null;
  }
}
