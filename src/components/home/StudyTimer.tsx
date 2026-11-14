import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw, CheckCircle, Bell, Settings2 } from 'lucide-react';
import { StudySession } from '../../types';

interface StudyTimerProps {
  onSessionComplete: (session: StudySession) => void;
  activeCourseTitle?: string;
  activeCourseCode?: string;
}

type TimerMode = 'pomodoro' | 'countdown' | 'stopwatch';
type PomodoroStage = 'focus' | 'shortBreak' | 'longBreak';

export const StudyTimer: React.FC<StudyTimerProps> = ({
  onSessionComplete,
  activeCourseTitle = 'General Computer Science',
  activeCourseCode = 'CSE'
}) => {
  const [mode, setMode] = useState<TimerMode>('pomodoro');
  const [pomodoroStage, setPomodoroStage] = useState<PomodoroStage>('focus');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [customMinutes, setCustomMinutes] = useState<number>(25);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [showSettings, setShowSettings] = useState<boolean>(false);

  // Pomodoro config (minutes)
  const [pomodoroFocus, setPomodoroFocus] = useState<number>(25);
  const [pomodoroShortBreak, setPomodoroShortBreak] = useState<number>(5);
  const [pomodoroLongBreak, setPomodoroLongBreak] = useState<number>(15);
  const [completedSessionsCount, setCompletedSessionsCount] = useState<number>(0);
  const completionHandledRef = useRef(false);

  useEffect(() => {
    localStorage.setItem('nexora_focus_timer_active', String(isRunning));
    return () => { localStorage.setItem('nexora_focus_timer_active', 'false'); };
  }, [isRunning]);

  // Accurate timekeeping reference
  const lastTickTimeRef = useRef<number | null>(null);

  // Target duration in seconds for countdowns
  const getTargetSeconds = (): number => {
    if (mode === 'stopwatch') return 0;
    if (mode === 'countdown') return customMinutes * 60;
    if (mode === 'pomodoro') {
      if (pomodoroStage === 'focus') return pomodoroFocus * 60;
      if (pomodoroStage === 'shortBreak') return pomodoroShortBreak * 60;
      return pomodoroLongBreak * 60;
    }
    return 25 * 60;
  };

  const targetSeconds = getTargetSeconds();

  // Play two short beeps over about two seconds through Web Audio.
  const playNotificationSound = () => {
    if (!soundEnabled) return;
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const notes = [
        { frequency: 880, start: 0, duration: 0.42 },
        { frequency: 880, start: 1.05, duration: 0.72 }
      ];
      const now = audioCtx.currentTime;
      for (const note of notes) {
        const oscillator = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const start = now + note.start;
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(note.frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.16, start + 0.025);
        gain.gain.setValueAtTime(0.16, start + note.duration * 0.55);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
        oscillator.connect(gain);
        gain.connect(audioCtx.destination);
        oscillator.start(start);
        oscillator.stop(start + note.duration);
      }
      window.setTimeout(() => { void audioCtx.close(); }, 2100);
    } catch (e) {
      console.warn('Audio playback not supported', e);
    }
  };

  // Timer loop with accurate elapsed delta
  useEffect(() => {
    let animFrame: number;

    const tick = () => {
      if (!isRunning) return;
      const now = Date.now();
      if (lastTickTimeRef.current !== null) {
        const deltaSeconds = (now - lastTickTimeRef.current) / 1000;
        setElapsedSeconds((prev) => {
          const next = prev + deltaSeconds;
          if (mode !== 'stopwatch' && next >= targetSeconds && !completionHandledRef.current) {
            completionHandledRef.current = true;
            handleComplete();
            return targetSeconds;
          }
          return next;
        });
      }
      lastTickTimeRef.current = now;
      animFrame = requestAnimationFrame(tick);
    };

    if (isRunning) {
      lastTickTimeRef.current = Date.now();
      animFrame = requestAnimationFrame(tick);
    } else {
      lastTickTimeRef.current = null;
    }

    return () => cancelAnimationFrame(animFrame);
  }, [isRunning, mode, targetSeconds]);

  const handleStart = () => {
    if (mode !== 'stopwatch' && elapsedSeconds >= targetSeconds) setElapsedSeconds(0);
    completionHandledRef.current = false;
    setIsRunning(true);
  };

  const handlePause = () => {
    setIsRunning(false);
  };

  const handleReset = () => {
    setIsRunning(false);
    completionHandledRef.current = false;
    setElapsedSeconds(0);
  };

  const handleComplete = () => {
    setIsRunning(false);
    playNotificationSound();

    const loggedDuration = Math.max(1, Math.round(targetSeconds / 60));

    if (mode === 'pomodoro' && pomodoroStage === 'focus') {
      setCompletedSessionsCount((c) => c + 1);
      // Auto advance to break
      const isLong = (completedSessionsCount + 1) % 4 === 0;
      setPomodoroStage(isLong ? 'longBreak' : 'shortBreak');
      setElapsedSeconds(0);
    } else if (mode === 'pomodoro') {
      // Returned from break
      setPomodoroStage('focus');
      setElapsedSeconds(0);
    }

    // Breaks are not study time; only log focused Pomodoro blocks or standalone timers.
    if (mode !== 'pomodoro' || pomodoroStage === 'focus') {
      onSessionComplete({
        id: `sess_${Date.now()}`,
        courseCode: activeCourseCode,
        courseTitle: activeCourseTitle,
        durationMinutes: loggedDuration,
        type: mode,
        timestamp: new Date().toISOString(),
        notes: `Completed ${mode} focus block for ${activeCourseTitle}.`
      });
    }
  };

  // Calculate display time
  const remainingSeconds = mode === 'stopwatch'
    ? Math.floor(elapsedSeconds)
    : Math.max(0, Math.ceil(targetSeconds - elapsedSeconds));

  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Progress for SVG ring (0 to 1)
  const progressRatio = mode === 'stopwatch'
    ? (elapsedSeconds % 60) / 60
    : targetSeconds > 0
    ? Math.min(1, elapsedSeconds / targetSeconds)
    : 0;

  const strokeDashoffset = 283 - 283 * progressRatio;

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h3 className="font-bold text-slate-100 text-base">Study Focus Timer</h3>
          <p className="text-xs text-slate-400">Pomodoro, countdown, and session logging</p>
        </div>

        {/* Mode Selector */}
        <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-xl border border-slate-800/80 text-xs">
          <button
            onClick={() => { setMode('pomodoro'); handleReset(); }}
            className={`px-3 py-1 font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'pomodoro' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            Pomodoro
          </button>
          <button
            onClick={() => { setMode('countdown'); handleReset(); }}
            className={`px-3 py-1 font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'countdown' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            Countdown
          </button>
          <button
            onClick={() => { setMode('stopwatch'); handleReset(); }}
            className={`px-3 py-1 font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'stopwatch' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            Stopwatch
          </button>
        </div>
      </div>

      {/* Pomodoro Stage Indicators */}
      {mode === 'pomodoro' && (
        <div className="flex items-center justify-center gap-2 mt-4 text-xs">
          <button
            onClick={() => { setPomodoroStage('focus'); handleReset(); }}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              pomodoroStage === 'focus' ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Focus ({pomodoroFocus}m)
          </button>
          <button
            onClick={() => { setPomodoroStage('shortBreak'); handleReset(); }}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              pomodoroStage === 'shortBreak' ? 'bg-sky-400 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Short Break ({pomodoroShortBreak}m)
          </button>
          <button
            onClick={() => { setPomodoroStage('longBreak'); handleReset(); }}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              pomodoroStage === 'longBreak' ? 'bg-indigo-400 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Long Break ({pomodoroLongBreak}m)
          </button>
        </div>
      )}

      {/* Circular Animated Timer Display */}
      <div className="flex flex-col items-center justify-center py-6">
        <div className="relative w-52 h-52 flex items-center justify-center">
          <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 100 100">
            {/* Background Track */}
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="transparent"
              stroke="#1e293b"
              strokeWidth="5"
            />
            {/* Active Animated Progress Arc */}
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="transparent"
              stroke="url(#timerGradient)"
              strokeWidth="5.5"
              strokeDasharray="283"
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              className="transition-all duration-200"
            />
            <defs>
              <linearGradient id="timerGradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#06b6d4" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
            </defs>
          </svg>

          {/* Time text centered */}
          <div className="absolute flex flex-col items-center justify-center text-center">
            <span className="text-4xl font-extrabold font-mono tabular-nums text-white tracking-tight">
              {formattedTime}
            </span>
            <span className="text-xs text-slate-400 mt-1 uppercase font-semibold tracking-wider">
              {mode === 'stopwatch' ? 'Elapsed' : pomodoroStage}
            </span>
          </div>
        </div>

        {/* Quick controls */}
        <div className="flex items-center gap-4 mt-5">
          <button
            onClick={handleReset}
            className="p-3 text-slate-400 hover:text-white bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl transition-colors cursor-pointer"
            title="Reset Timer"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          {isRunning ? (
            <button
              onClick={handlePause}
              className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl flex items-center gap-2 transition-transform active:scale-95 cursor-pointer shadow-lg shadow-amber-500/20"
            >
              <Pause className="w-5 h-5 fill-current" />
              <span>Pause</span>
            </button>
          ) : (
            <button
              onClick={handleStart}
              className="px-6 py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl flex items-center gap-2 transition-transform active:scale-95 cursor-pointer shadow-lg shadow-cyan-500/25"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Start Focus</span>
            </button>
          )}

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`p-3 border rounded-xl transition-colors cursor-pointer ${
              soundEnabled
                ? 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30'
                : 'text-slate-400 bg-slate-950 border-slate-800'
            }`}
            title={soundEnabled ? 'Chime Enabled' : 'Chime Muted'}
          >
            <Bell className="w-5 h-5" />
          </button>

          <button
            onClick={() => setShowSettings(!showSettings)}
            className="p-3 text-slate-400 hover:text-white bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl transition-colors cursor-pointer"
            title="Configure Durations"
          >
            <Settings2 className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Settings Drawer */}
      {showSettings && (
        <div className="mt-4 pt-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="text-slate-400 block mb-1">Focus (min):</label>
            <input
              type="number"
              min="1"
              max="120"
              value={pomodoroFocus}
              onChange={(e) => setPomodoroFocus(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white font-mono"
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Short Break (min):</label>
            <input
              type="number"
              min="1"
              max="60"
              value={pomodoroShortBreak}
              onChange={(e) => setPomodoroShortBreak(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white font-mono"
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Long Break (min):</label>
            <input
              type="number"
              min="1"
              max="60"
              value={pomodoroLongBreak}
              onChange={(e) => setPomodoroLongBreak(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white font-mono"
            />
          </div>
        </div>
      )}
    </div>
  );
};
