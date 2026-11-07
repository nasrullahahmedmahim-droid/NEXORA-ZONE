import React, { useState, useEffect } from 'react';
import { storageService } from '../../services/storage';
import { RotateCcw, Award, Clock, Layers, Sparkles } from 'lucide-react';
import confetti from 'canvas-confetti';

interface MemoryCard {
  id: number;
  symbol: string;
  name: string;
  isFlipped: boolean;
  isMatched: boolean;
}

const CS_CARDS_POOL = [
  { symbol: '🥞', name: 'Stack (LIFO)' },
  { symbol: '🚶', name: 'Queue (FIFO)' },
  { symbol: '🌲', name: 'AVL Tree' },
  { symbol: '🧭', name: 'Dijkstra' },
  { symbol: '🔒', name: 'Mutex Lock' },
  { symbol: '🌐', name: 'TCP Handshake' },
  { symbol: '🗄️', name: 'SQL Index' },
  { symbol: '⚡', name: 'Hash Table' }
];

export const MemoryMatchGame: React.FC = () => {
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [cards, setCards] = useState<MemoryCard[]>([]);
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [moves, setMoves] = useState<number>(0);
  const [timerSeconds, setTimerSeconds] = useState<number>(0);
  const [isGameActive, setIsGameActive] = useState<boolean>(false);
  const [isGameComplete, setIsGameComplete] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);

  const getPairsCount = () => {
    if (difficulty === 'easy') return 4;
    if (difficulty === 'medium') return 6;
    return 8;
  };

  const initGame = () => {
    const pairsCount = getPairsCount();
    const chosenPool = CS_CARDS_POOL.slice(0, pairsCount);
    
    // Duplicate for pairs
    const deck: MemoryCard[] = [];
    chosenPool.forEach((item, idx) => {
      deck.push({ id: idx * 2, symbol: item.symbol, name: item.name, isFlipped: false, isMatched: false });
      deck.push({ id: idx * 2 + 1, symbol: item.symbol, name: item.name, isFlipped: false, isMatched: false });
    });

    // Fisher-Yates Shuffle
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    setCards(deck);
    setFlippedIndices([]);
    setMoves(0);
    setTimerSeconds(0);
    setIsGameActive(true);
    setIsGameComplete(false);
    setIsEvaluating(false);
  };

  useEffect(() => {
    initGame();
  }, [difficulty]);

  // Timer loop
  useEffect(() => {
    if (!isGameActive || isGameComplete) return;
    const interval = setInterval(() => {
      setTimerSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isGameActive, isGameComplete]);

  const handleCardClick = (index: number) => {
    if (isEvaluating || cards[index].isMatched || cards[index].isFlipped) return;

    const newCards = [...cards];
    newCards[index].isFlipped = true;
    setCards(newCards);

    const newFlipped = [...flippedIndices, index];
    setFlippedIndices(newFlipped);

    if (newFlipped.length === 2) {
      setMoves((m) => m + 1);
      setIsEvaluating(true);

      const [idx1, idx2] = newFlipped;
      if (newCards[idx1].name === newCards[idx2].name) {
        // Matched!
        setTimeout(() => {
          newCards[idx1].isMatched = true;
          newCards[idx2].isMatched = true;
          setCards([...newCards]);
          setFlippedIndices([]);
          setIsEvaluating(false);

          // Check if all matched
          if (newCards.every((c) => c.isMatched)) {
            handleComplete(moves + 1);
          }
        }, 400);
      } else {
        // Unmatched, flip back
        setTimeout(() => {
          newCards[idx1].isFlipped = false;
          newCards[idx2].isFlipped = false;
          setCards([...newCards]);
          setFlippedIndices([]);
          setIsEvaluating(false);
        }, 900);
      }
    }
  };

  const handleComplete = (finalMoves: number) => {
    setIsGameComplete(true);
    confetti({ particleCount: 75, spread: 60, origin: { y: 0.6 } });

    const profile = storageService.getProfile();
    if (profile.stats.memoryBestMoves === 0 || finalMoves < profile.stats.memoryBestMoves) {
      profile.stats.memoryBestMoves = finalMoves;
      storageService.saveProfile(profile);
    }
  };

  const profile = storageService.getProfile();

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-lg">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-100 text-base">CS Memory Match</h3>
            <p className="text-xs text-slate-400">Pair fundamental computer science structures and patterns</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-0.5 bg-slate-950 rounded-lg border border-slate-800 text-xs">
            {(['easy', 'medium', 'hard'] as const).map((d) => (
              <button
                key={d}
                onClick={() => setDifficulty(d)}
                className={`px-3 py-1 font-semibold rounded capitalize cursor-pointer transition-colors ${
                  difficulty === d ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <button
            onClick={initGame}
            className="p-2 text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
            title="Restart Game"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="flex items-center justify-between py-4 text-xs font-mono text-slate-400">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-cyan-400" />
          <span>Timer: <strong className="text-white tabular-nums">{timerSeconds}s</strong></span>
        </div>
        <div>
          <span>Moves: <strong className="text-white tabular-nums">{moves}</strong></span>
        </div>
        <div>
          <span>Personal Best: <strong className="text-amber-400 tabular-nums">{profile.stats.memoryBestMoves || '—'} moves</strong></span>
        </div>
      </div>

      {/* Cards Grid */}
      <div className={`grid gap-3.5 max-w-xl mx-auto my-4 ${
        difficulty === 'easy' ? 'grid-cols-4' : difficulty === 'medium' ? 'grid-cols-4' : 'grid-cols-4'
      }`}>
        {cards.map((card, idx) => {
          const isShow = card.isFlipped || card.isMatched;

          return (
            <div
              key={card.id}
              onClick={() => handleCardClick(idx)}
              className={`h-24 md:h-28 rounded-xl border flex flex-col items-center justify-center p-2 text-center cursor-pointer select-none transition-all duration-300 transform ${
                isShow
                  ? card.isMatched
                    ? 'bg-emerald-950/40 border-emerald-500/50 shadow-sm'
                    : 'bg-slate-950 border-cyan-500/50 shadow-md scale-95'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              {isShow ? (
                <>
                  <span className="text-2xl md:text-3xl mb-1">{card.symbol}</span>
                  <span className="text-[10px] font-semibold text-slate-200 line-clamp-1">{card.name}</span>
                </>
              ) : (
                <div className="w-8 h-8 rounded-full bg-slate-900/80 border border-slate-800 flex items-center justify-center text-slate-400">
                  <Sparkles className="w-4 h-4" />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Game Complete Modal Overlay */}
      {isGameComplete && (
        <div className="text-center py-6 bg-slate-950/80 border border-slate-800 rounded-xl mt-6 space-y-3">
          <Award className="w-10 h-10 text-cyan-400 mx-auto" />
          <h4 className="text-lg font-bold text-white">Puzzle Solved!</h4>
          <p className="text-xs text-slate-400">
            Completed in <strong className="text-cyan-400 font-mono">{moves}</strong> moves and{' '}
            <strong className="text-cyan-400 font-mono">{timerSeconds}s</strong>.
          </p>
          <button
            onClick={initGame}
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-lg text-xs cursor-pointer inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Play Again</span>
          </button>
        </div>
      )}

    </div>
  );
};
