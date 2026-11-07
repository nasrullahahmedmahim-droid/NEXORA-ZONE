import React from 'react';
import { Swords, Brain, Layers, Keyboard, ArrowRight } from 'lucide-react';
import chessArenaImage from '../../assets/images/game_chess_tactics_1793898201097.jpg';
import quizArenaImage from '../../assets/images/game_quiz_arena_1793898201667.jpg';

interface GamesLandingProps {
  onSelectGame: (gameId: 'chess' | 'quiz-battle' | 'memory-match' | 'typing-speed') => void;
}

export const GamesLanding: React.FC<GamesLandingProps> = ({ onSelectGame }) => {
  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 relative overflow-hidden">
        <div className="relative z-10 max-w-2xl">
          <span className="text-xs uppercase font-mono tracking-wider text-cyan-400 font-semibold">
            NEXORA Academic Gaming Arcade
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1">
            Recharge, Compete, and Sharpen Your Mind
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
            All four games are fully playable. Challenge the tactical chess engine, duel peers in timed CS quizzes, test memory associations, or benchmark your code typing speed.
          </p>
        </div>
      </div>

      {/* The 4 Major Game Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Game 1: Chess */}
        <div
          onClick={() => onSelectGame('chess')}
          className="group bg-slate-900/80 hover:bg-slate-900 border border-slate-800 hover:border-cyan-500/40 rounded-2xl overflow-hidden cursor-pointer transition-all duration-300 shadow-sm flex flex-col justify-between"
        >
          <div className="relative h-48 w-full overflow-hidden bg-slate-950">
            <img
              src={chessArenaImage}
              alt="Chess Arena"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
            <div className="absolute top-4 left-4 p-2.5 bg-slate-950/80 backdrop-blur-md rounded-xl border border-slate-800 text-cyan-400">
              <Swords className="w-5 h-5" />
            </div>
          </div>

          <div className="p-6">
            <h3 className="text-lg font-bold text-white group-hover:text-cyan-400 transition-colors">
              Chess Arena
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Play chess against our tactical engine with legal moves, move notation, checkmate detection, and local 2-player mode.
            </p>

            <div className="flex items-center justify-between mt-5 pt-4 border-t border-slate-800/80 text-xs text-cyan-400 font-semibold">
              <span>Play Chess</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </div>

        {/* Game 2: Quiz Battle */}
        <div
          onClick={() => onSelectGame('quiz-battle')}
          className="group bg-slate-900/80 hover:bg-slate-900 border border-slate-800 hover:border-indigo-500/40 rounded-2xl overflow-hidden cursor-pointer transition-all duration-300 shadow-sm flex flex-col justify-between"
        >
          <div className="relative h-48 w-full overflow-hidden bg-slate-950">
            <img
              src={quizArenaImage}
              alt="Quiz Battle Arena"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
            <div className="absolute top-4 left-4 p-2.5 bg-slate-950/80 backdrop-blur-md rounded-xl border border-slate-800 text-indigo-400">
              <Brain className="w-5 h-5" />
            </div>
          </div>

          <div className="p-6">
            <h3 className="text-lg font-bold text-white group-hover:text-indigo-400 transition-colors">
              Quiz Battle
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Compete in academic computer science quizzes with timed rounds, live scoreboards, and instant explanations.
            </p>

            <div className="flex items-center justify-between mt-5 pt-4 border-t border-slate-800/80 text-xs text-indigo-400 font-semibold">
              <span>Enter Arena</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </div>

        {/* Game 3: Memory Match */}
        <div
          onClick={() => onSelectGame('memory-match')}
          className="group bg-slate-900/80 hover:bg-slate-900 border border-slate-800 hover:border-sky-500/40 rounded-2xl p-6 cursor-pointer transition-all duration-300 shadow-sm flex flex-col justify-between"
        >
          <div>
            <div className="p-3 bg-sky-500/10 text-sky-400 rounded-xl w-12 h-12 flex items-center justify-center mb-4">
              <Layers className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white group-hover:text-sky-400 transition-colors">
              Memory Match
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Pair fundamental data structures, graph traversals, and operating system concepts. Features difficulty levels and personal best tracking.
            </p>
          </div>

          <div className="flex items-center justify-between mt-6 pt-4 border-t border-slate-800/80 text-xs text-sky-400 font-semibold">
            <span>Play Memory Match</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </div>

        {/* Game 4: Typing Speed */}
        <div
          onClick={() => onSelectGame('typing-speed')}
          className="group bg-slate-900/80 hover:bg-slate-900 border border-slate-800 hover:border-emerald-500/40 rounded-2xl p-6 cursor-pointer transition-all duration-300 shadow-sm flex flex-col justify-between"
        >
          <div>
            <div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-xl w-12 h-12 flex items-center justify-center mb-4">
              <Keyboard className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white group-hover:text-emerald-400 transition-colors">
              Typing Speed
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Benchmark your typing speed on authentic computer science passages and C syntax. Includes live WPM and accuracy calculation.
            </p>
          </div>

          <div className="flex items-center justify-between mt-6 pt-4 border-t border-slate-800/80 text-xs text-emerald-400 font-semibold">
            <span>Start Speed Test</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </div>

      </div>
    </div>
  );
};
