import React, { useState, useEffect, useRef } from 'react';
import { TYPING_PASSAGES, TypingPassage } from '../../data/typingPassages';
import { storageService } from '../../services/storage';
import { Keyboard, Clock, RotateCcw, Award, CheckCircle2, AlertCircle } from 'lucide-react';
import confetti from 'canvas-confetti';

export const TypingSpeedGame: React.FC = () => {
  const [durationMode, setDurationMode] = useState<30 | 60 | 120>(60);
  const [passageIndex, setPassageIndex] = useState<number>(0);
  const [userInput, setUserInput] = useState<string>('');
  const [timeLeft, setTimeLeft] = useState<number>(60);
  const [isActive, setIsActive] = useState<boolean>(false);
  const [isFinished, setIsFinished] = useState<boolean>(false);
  const [elapsedTime, setElapsedTime] = useState<number>(0);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const passage: TypingPassage = TYPING_PASSAGES[passageIndex] || TYPING_PASSAGES[0];
  const targetText = passage.text;

  const resetTest = (newDuration: 30 | 60 | 120 = durationMode) => {
    setUserInput('');
    setTimeLeft(newDuration);
    setElapsedTime(0);
    setIsActive(false);
    setIsFinished(false);
    if (inputRef.current) inputRef.current.focus();
  };

  const switchPassage = () => {
    setPassageIndex((prev) => (prev + 1) % TYPING_PASSAGES.length);
    resetTest();
  };

  // Timer loop
  useEffect(() => {
    if (!isActive || isFinished) return;

    if (timeLeft <= 0) {
      finishTest();
      return;
    }

    const interval = setInterval(() => {
      setTimeLeft((prev) => prev - 1);
      setElapsedTime((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [isActive, isFinished, timeLeft]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    if (isFinished) return;

    if (!isActive && val.length > 0) {
      setIsActive(true);
    }

    setUserInput(val);

    // If typed entire passage
    if (val.length >= targetText.length) {
      finishTest();
    }
  };

  const finishTest = () => {
    setIsActive(false);
    setIsFinished(true);

    const metrics = computeMetrics();
    if (metrics.wpm >= 60) {
      confetti({ particleCount: 75, spread: 60, origin: { y: 0.6 } });
    }

    const profile = storageService.getProfile();
    if (metrics.wpm > profile.stats.typingBestWpm) {
      profile.stats.typingBestWpm = metrics.wpm;
      storageService.saveProfile(profile);
    }
  };

  const computeMetrics = () => {
    let correctChars = 0;
    let incorrectChars = 0;

    for (let i = 0; i < userInput.length; i++) {
      if (userInput[i] === targetText[i]) {
        correctChars++;
      } else {
        incorrectChars++;
      }
    }

    const totalTyped = userInput.length;
    const accuracy = totalTyped > 0 ? Math.round((correctChars / totalTyped) * 100) : 100;
    
    // Elapsed minutes
    const effectiveMinutes = Math.max(0.05, (durationMode - timeLeft) / 60);
    const wpm = Math.max(0, Math.round((correctChars / 5) / effectiveMinutes));

    return { correctChars, incorrectChars, accuracy, wpm };
  };

  const metrics = computeMetrics();
  const profile = storageService.getProfile();

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg">
            <Keyboard className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-100 text-base">CSE Typing Speed Benchmark</h3>
            <p className="text-xs text-slate-400">Technical passages and code syntax speed assessment</p>
          </div>
        </div>

        {/* Time duration mode toggles */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-0.5 bg-slate-950 rounded-lg border border-slate-800 text-xs">
            {([30, 60, 120] as const).map((sec) => (
              <button
                key={sec}
                onClick={() => { setDurationMode(sec); resetTest(sec); }}
                className={`px-3 py-1 font-semibold rounded cursor-pointer transition-colors ${
                  durationMode === sec ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>

          <button
            onClick={() => resetTest()}
            className="p-2 text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
            title="Reset Benchmark"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Telemetry Row */}
      <div className="flex items-center justify-between py-4 text-xs font-mono text-slate-400 border-b border-slate-800/60">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-cyan-400" />
          <span>Time Remaining: <strong className="text-white text-sm tabular-nums">{timeLeft}s</strong></span>
        </div>
        <div>
          <span>WPM: <strong className="text-cyan-400 text-sm font-bold tabular-nums">{metrics.wpm}</strong></span>
        </div>
        <div>
          <span>Accuracy: <strong className="text-emerald-400 text-sm font-bold tabular-nums">{metrics.accuracy}%</strong></span>
        </div>
        <div>
          <span>Personal Best: <strong className="text-amber-400 tabular-nums">{profile.stats.typingBestWpm} WPM</strong></span>
        </div>
      </div>

      {/* Target Passage Container */}
      <div className="mt-5 p-5 bg-slate-950/70 border border-slate-800 rounded-xl leading-relaxed select-none">
        <div className="flex items-center justify-between text-xs text-slate-400 mb-2 font-mono">
          <span>Passage: {passage.title} ({passage.category})</span>
          <button
            onClick={switchPassage}
            className="text-cyan-400 hover:underline cursor-pointer"
          >
            Switch Passage
          </button>
        </div>

        <div className="font-mono text-sm tracking-wide">
          {targetText.split('').map((char, index) => {
            let color = 'text-slate-400';
            if (index < userInput.length) {
              color = userInput[index] === char ? 'text-emerald-400 bg-emerald-950/30' : 'text-rose-400 bg-rose-950/40';
            } else if (index === userInput.length) {
              color = 'text-cyan-300 underline font-bold animate-pulse';
            }
            return (
              <span key={index} className={color}>
                {char}
              </span>
            );
          })}
        </div>
      </div>

      {/* User Typing Input Area */}
      <div className="mt-4">
        <textarea
          ref={inputRef}
          rows={3}
          value={userInput}
          onChange={handleInputChange}
          disabled={isFinished}
          placeholder={isActive ? '' : 'Start typing the passage above to begin the speed test...'}
          className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-xl p-4 font-mono text-sm text-white outline-none resize-none"
        />
      </div>

      {/* Final Results Modal */}
      {isFinished && (
        <div className="mt-6 p-6 bg-slate-950/90 border border-slate-800 rounded-2xl text-center space-y-4">
          <Award className="w-12 h-12 text-cyan-400 mx-auto" />
          <h3 className="text-xl font-bold text-white">Typing Test Finished!</h3>

          <div className="flex items-center justify-center gap-8 py-2">
            <div>
              <div className="text-3xl font-extrabold font-mono text-cyan-400 tabular-nums">{metrics.wpm}</div>
              <div className="text-xs text-slate-400 mt-1">Words Per Minute</div>
            </div>
            <div>
              <div className="text-3xl font-extrabold font-mono text-emerald-400 tabular-nums">{metrics.accuracy}%</div>
              <div className="text-xs text-slate-400 mt-1">Accuracy</div>
            </div>
            <div>
              <div className="text-3xl font-extrabold font-mono text-white tabular-nums">{metrics.correctChars}</div>
              <div className="text-xs text-slate-400 mt-1">Correct Characters</div>
            </div>
          </div>

          <button
            onClick={() => resetTest()}
            className="px-6 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Try Again</span>
          </button>
        </div>
      )}

    </div>
  );
};
