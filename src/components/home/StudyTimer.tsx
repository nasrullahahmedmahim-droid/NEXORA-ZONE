import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Pause, Play, RotateCcw, Settings2 } from 'lucide-react';
import type { StudySession } from '../../types';
import { learningIntelligence } from '../../services/learningIntelligence';
import { finishPomodoro, logPomodoroInterruption, POMODORO_PRESETS, PomodoroPresetId, PomodoroRecord, pausePomodoro, pomodoroRecommendation, recoverPomodoro, remainingPomodoroMs, safeDurationMinutes, startPomodoro } from '../../services/pomodoroEngine';

interface StudyTimerProps { ownerId: string; onSessionComplete: (session: StudySession) => void; activeCourseTitle?: string; activeCourseCode?: string }
const storageKey = (owner: string) => `nexora_pomodoro_v2_${encodeURIComponent(owner)}`;
const historyKey = (owner: string) => `nexora_pomodoro_history_v2_${encodeURIComponent(owner)}`;
const navigatorIntentKey = (owner: string) => `nexora_pomodoro_intent_${encodeURIComponent(owner)}`;
const freshRecord = (ownerId: string, preset: PomodoroPresetId, focusMinutes: number, breakMinutes: number, course: string, task = '', topic = ''): PomodoroRecord => ({ id: `pom_${crypto.randomUUID?.() || Date.now()}`, ownerId, preset, task, topic, course, focusMinutes, breakMinutes, accumulatedPauseMs: 0, elapsedBeforeRunMs: 0, status: 'idle', interruptionCount: 0, interruptions: [] });

export const StudyTimer: React.FC<StudyTimerProps> = ({ ownerId, onSessionComplete, activeCourseTitle = 'Independent Study', activeCourseCode = 'Independent' }) => {
  const [preset, setPreset] = useState<PomodoroPresetId>('revision');
  const [focusMinutes, setFocusMinutes] = useState(30);
  const [breakMinutes, setBreakMinutes] = useState(7);
  const [task, setTask] = useState('');
  const [topic, setTopic] = useState('');
  const [energy, setEnergy] = useState<'low' | 'medium' | 'high'>('medium');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [record, setRecord] = useState<PomodoroRecord | null>(() => { try { const saved = JSON.parse(localStorage.getItem(storageKey(ownerId)) || 'null'); return saved?.ownerId === ownerId ? saved : null; } catch { return null; } });
  const [history, setHistory] = useState<PomodoroRecord[]>(() => { try { return JSON.parse(localStorage.getItem(historyKey(ownerId)) || '[]').filter((item: PomodoroRecord) => item.ownerId === ownerId); } catch { return []; } });
  const [now, setNow] = useState(Date.now());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const activePreset = POMODORO_PRESETS.find((item) => item.id === preset)!;
  const recommendation = useMemo(() => pomodoroRecommendation({ preset, history, energy, difficulty }), [preset, history, energy, difficulty]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(ownerId)) || 'null');
      setRecord(saved?.ownerId === ownerId ? recoverPomodoro(saved, Date.now()) : null);
      const past = JSON.parse(localStorage.getItem(historyKey(ownerId)) || '[]');
      setHistory(Array.isArray(past) ? past.filter((item: PomodoroRecord) => item.ownerId === ownerId).slice(-200) : []);
    } catch { setRecord(null); setHistory([]); }
  }, [ownerId]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(navigatorIntentKey(ownerId));
      if (!raw) return;
      const intent = JSON.parse(raw);
      if (Date.now() - Date.parse(intent.createdAt) > 86_400_000) { localStorage.removeItem(navigatorIntentKey(ownerId)); return; }
      setTask(typeof intent.task === 'string' ? intent.task.slice(0, 160) : '');
      setTopic(typeof intent.topic === 'string' ? intent.topic.slice(0, 160) : '');
      setFocusMinutes(Math.max(5, Math.min(50, Math.floor(Number(intent.minutes) || 25))));
      setPreset('custom');
      localStorage.removeItem(navigatorIntentKey(ownerId));
    } catch { localStorage.removeItem(navigatorIntentKey(ownerId)); }
  }, [ownerId]);
  useEffect(() => { if (record?.ownerId === ownerId) localStorage.setItem(storageKey(ownerId), JSON.stringify(record)); }, [ownerId, record]);
  useEffect(() => { localStorage.setItem(historyKey(ownerId), JSON.stringify(history.slice(-200))); }, [ownerId, history]);
  useEffect(() => {
    if (record?.status !== 'running') return;
    const tick = () => { const time = Date.now(); setNow(time); if ((record.endsAt || Infinity) <= time) complete(record); };
    const interval = window.setInterval(tick, 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible); window.addEventListener('focus', onVisible);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, [record?.id, record?.status, record?.endsAt]);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === storageKey(ownerId) && event.newValue) { try { setRecord(recoverPomodoro(JSON.parse(event.newValue), Date.now())); } catch { /* another tab wrote malformed state; keep current state */ } } };
    window.addEventListener('storage', onStorage); return () => window.removeEventListener('storage', onStorage);
  }, [ownerId]);

  const begin = () => {
    if (record && ['running', 'paused'].includes(record.status)) return;
    const created = freshRecord(ownerId, preset, safeDurationMinutes(focusMinutes), safeDurationMinutes(breakMinutes, 60), activeCourseTitle || activeCourseCode, task.trim().slice(0, 160), topic.trim().slice(0, 120));
    const started = startPomodoro(created, Date.now()); setRecord(started);
    learningIntelligence.recordFocusSessionEvent({ studentId: ownerId, eventType: 'study_session_started', sessionId: started.id, course: started.course, topic: started.topic, metadata: { plannedMinutes: started.focusMinutes, preset: started.preset } });
  };
  const resume = () => { if (!record || record.status !== 'paused') return; setRecord(startPomodoro(record, Date.now())); learningIntelligence.recordFocusSessionEvent({ studentId: ownerId, eventType: 'study_session_resumed', sessionId: record.id, course: record.course, topic: record.topic }); };
  const pause = () => { if (!record || record.status !== 'running') return; setRecord(pausePomodoro(record, Date.now())); learningIntelligence.recordFocusSessionEvent({ studentId: ownerId, eventType: 'study_session_paused', sessionId: record.id, course: record.course, topic: record.topic }); };
  function complete(source: PomodoroRecord) {
    if (source.status !== 'running' || (source.endsAt || Infinity) > Date.now()) return;
    const storage = localStorage;
    const existing = JSON.parse(storage.getItem(storageKey(ownerId)) || 'null') as PomodoroRecord | null;
    if (existing?.id === source.id && existing.status === 'completed') { setRecord(existing); return; }
    const completed = finishPomodoro(source, Date.now());
    if (completed.status !== 'completed') return;
    storage.setItem(storageKey(ownerId), JSON.stringify(completed)); setRecord(completed); setHistory((items) => items.some((item) => item.id === completed.id) ? items : [...items, completed].slice(-200));
    if (soundEnabled) { try { const context = new AudioContext(); const oscillator = context.createOscillator(); const gain = context.createGain(); oscillator.frequency.value = 880; gain.gain.value = 0.08; oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + .25); window.setTimeout(() => void context.close(), 500); } catch { /* audio is optional */ } }
    learningIntelligence.recordFocusSessionEvent({ studentId: ownerId, eventType: 'study_session_completed', sessionId: completed.id, course: completed.course, topic: completed.topic, metadata: { plannedMinutes: completed.focusMinutes, activeSeconds: Math.round(completed.focusMinutes * 60), preset: completed.preset } });
    onSessionComplete({ id: completed.id, courseCode: activeCourseCode, courseTitle: completed.course, durationMinutes: completed.focusMinutes, type: 'pomodoro', timestamp: completed.completedAt || new Date().toISOString(), notes: `Completed ${completed.preset} focus block${completed.task ? `: ${completed.task}` : ''}. Timer completion is not an academic mastery result.` });
    setFeedbackOpen(true);
  }
  const reset = () => {
    if (record?.status === 'running' || record?.status === 'paused') setRecord({ ...record, status: 'cancelled' });
    else setRecord(null);
  };
  const interruption = () => {
    if (!record || record.status !== 'running') return;
    const reason = window.prompt('Optional: what interrupted your focus?');
    if (reason?.trim()) setRecord(logPomodoroInterruption(record, Date.now(), reason));
  };
  const applyPreset = (id: PomodoroPresetId) => { const next = POMODORO_PRESETS.find((item) => item.id === id)!; setPreset(id); setFocusMinutes(next.focusMinutes); setBreakMinutes(next.breakMinutes); };
  const active = record?.ownerId === ownerId ? record : null;
  const remaining = active ? remainingPomodoroMs(active, now) : recommendation.focusMinutes * 60_000;
  const minutes = Math.floor(remaining / 60000); const seconds = Math.floor((remaining % 60000) / 1000);
  const progress = active?.status === 'running' || active?.status === 'paused' ? 1 - remaining / (active.focusMinutes * 60000) : 0;

  return <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-sm">
    <header className="flex items-center justify-between border-b border-slate-800 pb-4"><div><h3 className="text-base font-bold text-slate-100">Adaptive Study Timer</h3><p className="text-xs text-slate-400">Timestamp based focus sessions · breaks are optional</p></div><button onClick={() => setSoundEnabled(!soundEnabled)} aria-label={soundEnabled ? 'Mute chime' : 'Enable chime'} className={`rounded-lg border p-2 ${soundEnabled ? 'border-cyan-500/30 text-cyan-300' : 'border-slate-800 text-slate-500'}`}><Bell size={16}/></button></header>
    <div className="mt-4 grid gap-2 sm:grid-cols-3"><label className="text-[10px] text-slate-400">Preset<select disabled={Boolean(active && ['running','paused'].includes(active.status))} value={preset} onChange={(event) => applyPreset(event.target.value as PomodoroPresetId)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white">{POMODORO_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="text-[10px] text-slate-400">Course<input value={activeCourseTitle} readOnly className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-300"/></label><label className="text-[10px] text-slate-400">Task<input disabled={Boolean(active && ['running','paused'].includes(active.status))} value={task} onChange={(event) => setTask(event.target.value)} maxLength={160} placeholder="Optional concrete goal" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"/></label></div>
    <div className="mt-2 grid gap-2 sm:grid-cols-3"><label className="text-[10px] text-slate-400">Topic<input disabled={Boolean(active && ['running','paused'].includes(active.status))} value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={120} placeholder="Optional topic" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"/></label><label className="text-[10px] text-slate-400">Energy check-in<select value={energy} onChange={(event) => setEnergy(event.target.value as typeof energy)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label><label className="text-[10px] text-slate-400">Task difficulty<select value={difficulty} onChange={(event) => setDifficulty(event.target.value as typeof difficulty)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label></div>
    <div className="my-4 rounded-xl border border-cyan-500/20 bg-cyan-950/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-cyan-100">Suggested: {recommendation.focusMinutes} min focus · {recommendation.breakMinutes} min break</p><button onClick={() => { setFocusMinutes(recommendation.focusMinutes); setBreakMinutes(recommendation.breakMinutes); }} className="rounded-lg border border-cyan-500/30 px-2 py-1 text-[10px] text-cyan-100">Use suggestion</button></div><p className="mt-1 text-[10px] leading-4 text-slate-400">{recommendation.explanation}</p></div>
    {active && ['running','paused'].includes(active.status) && <div className="mb-3 text-center text-[10px] text-amber-200">Recovered session · {active.task || active.topic || active.course} · {active.status}. Ends at {active.endsAt ? new Date(active.endsAt).toLocaleTimeString() : 'paused'}.</div>}
    <div className="flex flex-col items-center py-3"><div className="relative grid h-48 w-48 place-items-center"><svg className="h-full w-full -rotate-90" viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" fill="none" stroke="#1e293b" strokeWidth="5"/><circle cx="50" cy="50" r="45" fill="none" stroke="#22d3ee" strokeWidth="5.5" strokeDasharray="283" strokeDashoffset={283 - 283 * Math.max(0, Math.min(1, progress))} strokeLinecap="round"/></svg><div className="absolute text-center"><span className="font-mono text-4xl font-extrabold tabular-nums text-white">{String(minutes).padStart(2,'0')}:{String(seconds).padStart(2,'0')}</span><p className="text-[10px] uppercase tracking-wider text-slate-400">{active?.status === 'paused' ? 'paused' : active?.status === 'completed' ? 'completed' : 'focus'}</p></div></div>
      <div className="mt-3 flex items-center gap-3"><button onClick={reset} aria-label="Reset or cancel timer" className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-slate-400"><RotateCcw size={18}/></button>{active?.status === 'running' ? <button onClick={pause} className="flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-3 font-bold text-slate-950"><Pause size={18}/> Pause</button> : active?.status === 'paused' ? <button onClick={resume} className="flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-3 font-bold text-slate-950"><Play size={18}/> Resume</button> : <button onClick={begin} className="flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-3 font-bold text-slate-950"><Play size={18}/> Start focus</button>}<button onClick={() => setShowSettings(!showSettings)} aria-label="Configure timer durations" className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-slate-400"><Settings2 size={18}/></button></div>
      {active?.status === 'running' && <button onClick={interruption} className="mt-2 text-[10px] text-slate-500 hover:text-amber-200">Log an interruption</button>}</div>
    {showSettings && <div className="grid gap-3 border-t border-slate-800 pt-3 sm:grid-cols-2"><label className="text-[10px] text-slate-400">Focus minutes<input type="number" min={1} max={180} value={focusMinutes} onChange={(event) => setFocusMinutes(safeDurationMinutes(Number(event.target.value)))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"/></label><label className="text-[10px] text-slate-400">Break minutes<input type="number" min={1} max={60} value={breakMinutes} onChange={(event) => setBreakMinutes(safeDurationMinutes(Number(event.target.value),60))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"/></label></div>}
    {feedbackOpen && <div className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-3"><p className="text-xs font-semibold text-emerald-100">How did the session go? (optional)</p><div className="mt-2 flex flex-wrap gap-2"><label className="text-[10px] text-slate-300">Focus<select onChange={(event) => setRecord((current) => current ? { ...current, focusFeedback: event.target.value as PomodoroRecord['focusFeedback'] } : current)} className="ml-1 rounded bg-slate-950 p-1"><option value="">Select</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label><label className="text-[10px] text-slate-300">Task completed?<select onChange={(event) => setRecord((current) => current ? { ...current, taskCompleted: event.target.value === 'yes' } : current)} className="ml-1 rounded bg-slate-950 p-1"><option value="">Skip</option><option value="yes">Yes</option><option value="no">Not yet</option></select></label><button onClick={() => setFeedbackOpen(false)} className="ml-auto text-[10px] text-slate-400">Done</button></div></div>}
    {active?.status === 'completed' && <div className="mt-3 flex items-center justify-between rounded-lg bg-emerald-950/20 p-2 text-[10px] text-emerald-100"><span>Planned {active.focusMinutes} min · Actual {Math.round(active.focusMinutes * 60)} sec · interruptions {active.interruptionCount}</span><button onClick={() => setFeedbackOpen(true)} className="underline">Add feedback</button></div>}
    <p className="mt-3 text-[10px] leading-4 text-slate-500">Completion and academic learning are tracked separately. Break suggestions are optional; timer minutes never count as mastery evidence. Session data is saved to this account’s browser and summarized in existing study history.</p>
  </div>;
};
