import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Eye, EyeOff, Trash2 } from 'lucide-react';
import { learningIntelligence } from '../../services/learningIntelligence';
import { deleteFocusGuardianState, FocusGuardianSample, FocusGuardianState, focusGuardianStorageKey, readFocusGuardianState, visibleDeltaSeconds } from '../../services/focusGuardian';

const blank = (): FocusGuardianState => ({ enabled: false, samples: [] });

export const FocusGuardian: React.FC<{ ownerId: string; onStartFocusRoom?: () => void }> = ({ ownerId, onStartFocusRoom }) => {
  const [saved, setSaved] = useState<FocusGuardianState>(() => readFocusGuardianState(localStorage, ownerId));
  const [running, setRunning] = useState(false);
  const [visible, setVisible] = useState(document.visibilityState === 'visible');
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [selfFocus, setSelfFocus] = useState<'low'|'medium'|'high'>('medium');
  const [taskProgress, setTaskProgress] = useState('');
  const [notice, setNotice] = useState('');
  const [lastActivityAt, setLastActivityAt] = useState(Date.now());
  const startedAt = useRef(0);
  const lastTickAt = useRef(Date.now());
  const sessionVisibleSeconds = useRef(0);
  const interruptionCount = useRef(0);
  const [now, setNow] = useState(Date.now());

  useEffect(() => { setSaved(readFocusGuardianState(localStorage, ownerId)); setRunning(false); setActiveSeconds(0); sessionVisibleSeconds.current = 0; }, [ownerId]);
  useEffect(() => { localStorage.setItem(focusGuardianStorageKey(ownerId), JSON.stringify(saved)); }, [ownerId, saved]);
  useEffect(() => {
    if (!running) return;
    const settle = () => {
      const current = Date.now(); const isVisible = document.visibilityState === 'visible';
      if (!isVisible && visible) interruptionCount.current += 1;
      if (visible) {
        sessionVisibleSeconds.current += visibleDeltaSeconds(lastTickAt.current, current, visible);
        setActiveSeconds(sessionVisibleSeconds.current);
      }
      setVisible(isVisible); lastTickAt.current = current; setNow(current);
    };
    const interval = window.setInterval(settle, 1000);
    document.addEventListener('visibilitychange', settle); window.addEventListener('focus', settle); window.addEventListener('blur', settle);
    const activity = () => { if (document.visibilityState === 'visible') setLastActivityAt(Date.now()); };
    const names: Array<keyof WindowEventMap> = ['pointerdown','keydown','touchstart','wheel'];
    names.forEach((name) => window.addEventListener(name, activity, { passive: true }));
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', settle); window.removeEventListener('focus', settle); window.removeEventListener('blur', settle); names.forEach((name) => window.removeEventListener(name, activity)); };
  }, [running, visible]);

  const start = () => { sessionVisibleSeconds.current = 0; interruptionCount.current = 0; setActiveSeconds(0); startedAt.current = Date.now(); lastTickAt.current = startedAt.current; setLastActivityAt(startedAt.current); setVisible(document.visibilityState === 'visible'); setRunning(true); setSaved((current) => ({ ...current, enabled: true })); learningIntelligence.recordFocusSessionEvent({ studentId: ownerId, eventType: 'study_session_started', module: 'focus_guardian', sessionId: `focus_guardian_${ownerId}_${startedAt.current}`, metadata: { mode: 'camera_free' } }); };
  const stop = () => {
    const endedAt = Date.now();
    const sample: FocusGuardianSample = { id: `fg_${ownerId}_${startedAt.current}`, startedAt: new Date(startedAt.current).toISOString(), endedAt: new Date(endedAt).toISOString(), visibleSeconds: sessionVisibleSeconds.current, interruptionCount: interruptionCount.current, selfReportedFocus: selfFocus, taskProgressRecorded: Boolean(taskProgress.trim()) };
    setSaved((current) => ({ ...current, enabled: false, samples: [...current.samples, sample].slice(-100) })); setRunning(false); setTaskProgress('');
    learningIntelligence.recordFocusSessionEvent({ studentId: ownerId, eventType: 'study_session_completed', module: 'focus_guardian', sessionId: `focus_guardian_${ownerId}_${startedAt.current}`, metadata: { durationSeconds: sessionVisibleSeconds.current, visibilityChanges: interruptionCount.current, selfReportedFocus: selfFocus, taskProgressRecorded: Boolean(taskProgress.trim()) } });
  };
  const removeData = async () => { if (!window.confirm('Delete this browser’s saved Focus Guardian summaries and NALI activity events for this account?')) return; deleteFocusGuardianState(localStorage, ownerId); setSaved(blank()); setRunning(false); setActiveSeconds(0); sessionVisibleSeconds.current = 0; interruptionCount.current = 0; setNotice(''); try { const deleted = await learningIntelligence.deleteModuleLearningEvents(ownerId, 'focus_guardian'); setNotice(deleted ? 'Guardian summaries and learning events were deleted.' : 'Local Guardian data was deleted; cloud event removal could not be confirmed and may need a retry.'); } catch { setNotice('Local Guardian data was deleted; cloud event removal could not be confirmed.'); } };
  const latest = saved.samples.at(-1);
  const idleSeconds = Math.floor((now - lastActivityAt) / 1000);
  const totalVisibleMinutes = useMemo(() => Math.floor(saved.samples.reduce((sum, sample) => sum + sample.visibleSeconds, 0) / 60), [saved.samples]);

  return <section className="mt-5 rounded-2xl border border-violet-400/20 bg-violet-950/15 p-4 sm:p-5" aria-labelledby="focus-guardian-title">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 id="focus-guardian-title" className="flex items-center gap-2 text-sm font-semibold text-white"><Activity size={15} className="text-violet-200"/>Focus Guardian · camera-free</h4><p className="mt-1 max-w-2xl text-[10px] leading-5 text-slate-400">Tracks only this tab’s visibility, simple activity timing, and your optional self-report. It cannot measure attention, comprehension, sleep, or effort. Starting shares coarse session metrics with your account’s NALI activity history.</p></div><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] ${running ? 'bg-emerald-500/15 text-emerald-100' : 'bg-slate-800 text-slate-400'}`}>{visible ? <Eye size={11}/> : <EyeOff size={11}/>} {running ? visible ? 'Visible tab' : 'Tab hidden' : 'Monitoring off'}</span></div>
    {!running ? <div className="mt-3 flex flex-wrap items-center gap-2"><button onClick={start} className="rounded-lg bg-violet-300 px-3 py-2 text-[10px] font-semibold text-slate-950">Start camera-free check-in</button>{onStartFocusRoom && <button onClick={onStartFocusRoom} className="rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-3 py-2 text-[10px] font-semibold text-cyan-100">Open immersive study room</button>}<span className="text-[9px] text-slate-500">Starts only when you choose; measurements stay in this account’s browser.</span></div> : <div className="mt-3 grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-slate-950/60 p-3"><p className="text-[9px] text-slate-500">Measured, local estimate</p><p className="mt-1 text-sm font-semibold text-violet-100">{Math.floor(activeSeconds/60)} min visible</p><p className="text-[9px] text-slate-500">Visibility-based; medium confidence; not verified study time.</p></div><div className="rounded-lg bg-slate-950/60 p-3"><p className="text-[9px] text-slate-500">Activity signal</p><p className="mt-1 text-sm font-semibold text-slate-200">{idleSeconds > 60 ? `${Math.floor(idleSeconds/60)} min since input` : 'Recent input'}</p><p className="text-[9px] text-slate-500">Pointer/key/touch/wheel; weak signal and can miss reading.</p></div><label className="rounded-lg bg-slate-950/60 p-3 text-[9px] text-slate-400">How focused do you feel?<select value={selfFocus} onChange={(event) => setSelfFocus(event.target.value as typeof selfFocus)} className="mt-1 w-full rounded bg-slate-900 p-1.5 text-xs text-white"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label><label className="sm:col-span-2 text-[9px] text-slate-400">Optional task progress<input value={taskProgress} onChange={(event) => setTaskProgress(event.target.value)} maxLength={300} placeholder="Questions attempted, section completed, or next step" className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 p-2 text-xs text-white"/></label><button onClick={stop} className="self-end rounded-lg border border-violet-300/30 px-3 py-2 text-[10px] text-violet-100">Stop and save check-in</button><p className="sm:col-span-3 text-[9px] text-slate-500">One visibility change has occurred {interruptionCount.current} time{interruptionCount.current === 1 ? '' : 's'}. No label is inferred from these signals.</p></div>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3"><p className="text-[9px] leading-4 text-slate-500">Saved summaries: {saved.samples.length} check-ins · {totalVisibleMinutes} visible minutes · {latest ? `last self-report: ${latest.selfReportedFocus || 'none'}` : 'no check-ins yet'} · vision mode unavailable {notice && `· ${notice}`}</p><button onClick={() => void removeData()} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[9px] text-slate-500 hover:text-rose-200"><Trash2 size={11}/>Delete Guardian data</button></div>
  </section>;
};
