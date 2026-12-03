import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, BookOpenCheck, Bot, Camera, Check, CircleAlert, Code2, FileImage, FileText, Image, Maximize2, Pause, Play, Presentation, Shield, Square, Wrench, X } from 'lucide-react';
import type { DocumentItem } from '../../types';
import { studyLockerService, StudyLockerSession } from '../../services/studyLocker';
import { storageService } from '../../services/storage';

const LockerWorkspace = lazy(() => import('./StudyWorkspace').then((module) => ({ default: module.StudyWorkspace })));
type LockerTool = 'reader' | 'tutor' | 'coding' | 'board' | 'tracker';
const lockerTools: Array<{ id: LockerTool; title: string; description: string; icon: React.ElementType }> = [
  { id: 'tutor', title: 'AI Study Assistant', description: 'Ask questions with document context.', icon: Bot },
  { id: 'coding', title: 'Code Environment', description: 'Open Coding Lab beside your study material.', icon: Code2 },
  { id: 'reader', title: 'Notes & Document Opener', description: 'Read PDFs, PPTX, DOCX, images and keep BookNote notes.', icon: FileText },
  { id: 'board', title: 'Smart Board', description: 'Draw and explain ideas alongside your material.', icon: BookOpen },
  { id: 'tracker', title: 'Focus Guardian', description: 'Optional face and ambient voice signals. Camera and mic stay off until you enable them.', icon: Camera }
];

interface Props { ownerId: string; documents: DocumentItem[]; onClose: () => void; onSignIn: () => void }
const allowedMinutes = (value: number) => Math.max(1, Math.min(360, Math.round(Number.isFinite(value) ? value : 25)));
const elapsedSeconds = (session: StudyLockerSession, now: number) => {
  if (session.status !== 'running') return Math.max(0, Math.min(21600, session.active_seconds || 0));
  const started = Date.parse(session.started_at);
  const ended = now;
  return Math.max(0, Math.min(21600, Math.floor((ended - started) / 1000) - session.pause_duration_seconds));
};
const activeStatus = (session: StudyLockerSession | null) => Boolean(session && ['planned','running','paused','interrupted'].includes(session.status));

export const StudyLocker: React.FC<Props> = ({ ownerId, documents, onClose, onSignIn }) => {
  const [workspaceTool, setWorkspaceTool] = useState<LockerTool | null>(null);
  const profile = storageService.getProfile();
  const [session, setSession] = useState<StudyLockerSession|null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [goal, setGoal] = useState('');
  const [course, setCourse] = useState('');
  const [topic, setTopic] = useState('');
  const [minutes, setMinutes] = useState(45);
  const [difficulty, setDifficulty] = useState<'easy'|'medium'|'hard'>('medium');
  const [mode, setMode] = useState<'standard'|'workspace'|'immersive'>('standard');
  const [pomodoroPreset, setPomodoroPreset] = useState('none');
  const [materials, setMaterials] = useState<string[]>([]);
  const [guardian, setGuardian] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [exitPrompt, setExitPrompt] = useState(false);
  const [reflection, setReflection] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [learningOutcome, setLearningOutcome] = useState('not_assessed');
  const [showFinish, setShowFinish] = useState(false);
  const [technicalNotice, setTechnicalNotice] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const startedAt = useRef<number>(Date.now());
  const elapsedBase = useRef(0);
  const docs = useMemo(() => documents.filter((doc) => doc.studentId === ownerId), [documents, ownerId]);
  const progress = session ? Math.min(100, Math.round(elapsedSeconds(session, now) / Math.max(1, session.session_metadata.plannedMinutes * 60) * 100)) : 0;

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const current = await studyLockerService.active(); setSession(current);
      if (current) { elapsedBase.current = Math.max(0, current.active_seconds || 0); startedAt.current = Date.now(); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load the active study commitment.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh, ownerId]);
  useEffect(() => { const tick = () => setNow(Date.now()); const id = window.setInterval(tick, 1000); return () => window.clearInterval(id); }, []);
  useEffect(() => {
    if (!session || session.status !== 'running') return;
    const interruptWhenHidden = () => {
      if (document.visibilityState === 'hidden') void studyLockerService.transition(session.id, 'interrupted', { activeSeconds: elapsedSeconds(session, Date.now()) }).then(setSession).catch(() => setTechnicalNotice('Could not sync the interruption yet. Your last session state is still saved on the server.'));
    };
    document.addEventListener('visibilitychange', interruptWhenHidden);
    return () => document.removeEventListener('visibilitychange', interruptWhenHidden);
  }, [session?.id, session?.status]);
  useEffect(() => {
    const fullscreenChanged = () => { if (session?.session_metadata.mode === 'immersive' && activeStatus(session) && !document.fullscreenElement) setExitPrompt(true); };
    document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => document.removeEventListener('fullscreenchange', fullscreenChanged);
  }, [session?.id, session?.status, session?.session_metadata.mode]);

  const create = async () => {
    if (!goal.trim()) { setError('Write one concrete study goal before starting.'); return; }
    if (ownerId === 'guest') { onSignIn(); setError('Sign in to save and resume a Study Locker commitment across refreshes.'); return; }
    setBusy(true); setError('');
    try {
      const created = await studyLockerService.start({ idempotencyKey: crypto.randomUUID(), goal: goal.trim(), plannedMinutes: allowedMinutes(minutes), courseId: course || undefined, topic: topic.trim(), difficulty, materials, mode, guardian, pomodoroPreset: pomodoroPreset === 'none' ? undefined : pomodoroPreset, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
      elapsedBase.current = 0; startedAt.current = Date.now(); setSession(created);
      if (mode === 'immersive' && root.current?.requestFullscreen) await root.current.requestFullscreen().catch(() => setTechnicalNotice('Full screen is unavailable here. Your voluntary session is still active.'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start the commitment.'); }
    finally { setBusy(false); }
  };
  const transition = async (status: StudyLockerSession['status'], extra: Record<string, unknown> = {}) => {
    if (!session) return;
    setBusy(true); setError('');
    try {
      const activeSeconds = elapsedSeconds(session, Date.now());
      const updated = await studyLockerService.transition(session.id, status, { activeSeconds, ...extra });
      elapsedBase.current = updated.active_seconds || activeSeconds; startedAt.current = Date.now(); setSession(updated);
      if (status === 'completed' || status === 'cancelled' || status === 'failed') setShowFinish(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The commitment could not be updated. Refresh to see its current state.'); }
    finally { setBusy(false); }
  };
  const pause = () => void transition('paused');
  const resume = () => void transition('running');
  const onExit = () => {
    if (session && activeStatus(session)) {
      setExitPrompt(true);
      return;
    }
    onClose();
  };
  const openWorkspaceTool = (tool: LockerTool) => {
    if (profile.id !== ownerId) { onSignIn(); return; }
    setWorkspaceTool(tool);
  };
  const finish = () => void transition('completed', { learningOutcome, reflection, nextAction, evidence: evidenceText.trim() ? { noteOrProgress: evidenceText.trim() } : {} });
  const recordInterruption = () => void transition('interrupted');

  return <div ref={root} className="fixed inset-0 z-[120] overflow-y-auto bg-slate-950 p-4 text-white sm:p-7" role="dialog" aria-modal="true" aria-labelledby="locker-title">
    <div className="mx-auto max-w-4xl">
      <header className="flex items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-200"><Shield size={19}/></span><div><h2 id="locker-title" className="text-lg font-bold">Study Locker</h2><p className="text-xs text-slate-400">A voluntary study commitment · camera and mic optional</p></div></div><button onClick={onExit} aria-label="Exit Study Locker" className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white"><X size={17}/></button></header>
      <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-[11px] leading-5 text-amber-100">This helps you keep a commitment; it cannot prevent closing the browser, switching devices, or shutting down. Full-screen mode is a normal browser feature with an exit. Focus Guardian is optional: camera and microphone are off until you enable each tracker, and signals are processed on your device.</div>
      <section className="mt-4 rounded-2xl border border-emerald-900/60 bg-slate-900/80 p-4" aria-label="Study Locker tools">
        <div className="mb-3 flex items-center gap-2"><Wrench size={16} className="text-emerald-200"/><div><h3 className="text-xs font-bold text-slate-100">Study tools</h3><p className="text-[10px] text-slate-400">Open tools together in your movable, resizable study workspace.</p></div></div>
        <div className="grid gap-2 sm:grid-cols-2">{lockerTools.map(({ id, title, description, icon: Icon }) => <button key={id} type="button" onClick={() => openWorkspaceTool(id)} className={`flex min-w-0 items-start gap-3 rounded-xl border p-3 text-left transition-colors ${workspaceTool === id ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/60 hover:border-cyan-400/40 hover:bg-slate-900'}`}><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-cyan-400/10 text-cyan-200"><Icon size={17}/></span><span className="min-w-0"><span className="flex items-center gap-2 text-xs font-semibold text-white">{title}{workspaceTool === id && <span className="text-[9px] font-medium text-emerald-200">Open</span>}</span><span className="mt-1 block text-[10px] leading-4 text-slate-400">{description}</span></span></button>)}</div>
      </section>
      {loading ? <p className="py-10 text-center text-sm text-slate-400">Loading your active commitment…</p> : !session ? <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"><h3 className="text-sm font-semibold">Create a commitment</h3><p className="mt-1 text-[11px] text-slate-400">Choose a concrete task and a duration you can adjust later.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-slate-300">Course<input value={course} onChange={(e) => setCourse(e.target.value)} maxLength={120} placeholder="Independent study" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"/></label><label className="text-xs text-slate-300">Topic<input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={160} placeholder="Chapter or topic" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"/></label><label className="sm:col-span-2 text-xs text-slate-300">Concrete goal<textarea value={goal} onChange={(e) => setGoal(e.target.value.slice(0,240))} rows={2} placeholder="For example: solve questions 1–8 and review errors" className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"/></label><label className="text-xs text-slate-300">Planned minutes<input type="number" min={1} max={360} value={minutes} onChange={(e) => setMinutes(allowedMinutes(Number(e.target.value)))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"/></label><label className="text-xs text-slate-300">Difficulty<select value={difficulty} onChange={(e) => setDifficulty(e.target.value as typeof difficulty)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label><label className="text-xs text-slate-300">Mode<select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"><option value="standard">Standard focus</option><option value="workspace">NEXORA workspace focus</option><option value="immersive">Full-screen immersive</option></select></label><label className="text-xs text-slate-300">Optional Pomodoro preset<select value={pomodoroPreset} onChange={(e) => setPomodoroPreset(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"><option value="none">No linked preset</option><option value="deep-focus">Deep Focus</option><option value="quick-focus">Quick Focus</option><option value="revision">Revision</option><option value="exam-prep">Exam Prep</option><option value="problem-solving">Problem Solving</option><option value="custom">Custom</option></select></label><label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={guardian} onChange={(e) => setGuardian(e.target.checked)}/> Add camera-free Focus Guardian signals</label><div className="sm:col-span-2"><p className="mb-2 text-xs text-slate-300">Study materials (optional)</p><div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">{docs.map((doc) => <label key={doc.id} className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2 py-1.5 text-[10px] text-slate-300"><input type="checkbox" checked={materials.includes(doc.id)} onChange={(e) => setMaterials((current) => e.target.checked ? [...current, doc.id].slice(0,12) : current.filter((id) => id !== doc.id))}/>{doc.name}</label>)}{!docs.length && <span className="text-[10px] text-slate-500">Open documents in Workspace to attach study materials.</span>}</div></div></div><button onClick={create} disabled={busy} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-50"><BookOpenCheck size={15}/>{busy ? 'Starting…' : 'Start commitment'}</button></section> : <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] uppercase tracking-wider text-emerald-200">{session.status} commitment · {session.session_metadata.mode}</p><h3 className="mt-1 text-base font-bold">{session.session_metadata.goal}</h3><p className="mt-1 text-xs text-slate-400">{session.course_id || 'Independent study'}{session.topic_id ? ` · ${session.topic_id}` : ''} · planned {session.session_metadata.plannedMinutes} min · {session.session_metadata.difficulty}</p></div><button onClick={onExit} className="rounded-lg border border-slate-700 px-3 py-2 text-[10px] text-slate-300"><Maximize2 size={13} className="mr-1 inline"/>Leave locker view</button></div><div className="mt-5"><div className="flex items-center justify-between text-[10px] text-slate-400"><span>Commitment progress</span><span>{Math.floor(elapsedSeconds(session, now)/60)} min active · {progress}% planned</span></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-emerald-400" style={{width:`${progress}%`}}/></div></div>{session.status === 'interrupted' && <p className="mt-4 rounded-lg bg-amber-950/30 p-3 text-xs text-amber-100">The page was hidden or interrupted. This does not mark the commitment failed. Resume when ready.</p>}<div className="mt-5 flex flex-wrap gap-2">{session.status === 'running' ? <button disabled={busy} onClick={pause} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 px-3 py-2 text-xs text-amber-100"><Pause size={14}/> Pause</button> : <button disabled={busy} onClick={resume} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 px-3 py-2 text-xs text-emerald-100"><Play size={14}/> Resume</button>}<button disabled={busy} onClick={() => setShowFinish(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950"><Check size={14}/> Finish and reflect</button><button disabled={busy} onClick={recordInterruption} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">Mark interrupted</button><button disabled={busy} onClick={onExit} className="rounded-lg border border-rose-400/20 px-3 py-2 text-xs text-rose-200"><Square size={13} className="mr-1 inline"/>Exit options</button></div>{session.session_metadata.pomodoroPreset && <p className="mt-3 text-[10px] text-cyan-200">Linked Pomodoro preset: {session.session_metadata.pomodoroPreset}</p>}{session.session_metadata.materials?.length > 0 && <div className="mt-4 rounded-lg border border-slate-800 p-3"><p className="mb-2 text-[10px] font-semibold text-slate-300">Selected materials</p>{session.session_metadata.materials.map((id) => { const doc = docs.find((item) => item.id === id); return <p key={id} className="text-[10px] text-slate-400">{doc?.name || 'Saved study material'}</p>; })}</div>}</section>}
      {showFinish && session && <section className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-4"><h3 className="text-sm font-semibold">Session reflection</h3><p className="mt-1 text-[10px] text-slate-400">Commitment completion and learning progress are separate. You can finish without claiming mastery.</p><label className="mt-3 block text-xs text-slate-300">Learning outcome<select value={learningOutcome} onChange={(e) => setLearningOutcome(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs"><option value="not_assessed">Not assessed</option><option value="progress_made">Made progress</option><option value="goal_achieved_self_reported">Goal achieved (self-reported)</option><option value="needs_more_work">Needs more work</option></select></label><label className="mt-3 block text-xs text-slate-300">Evidence or progress<textarea value={evidenceText} onChange={(e) => setEvidenceText(e.target.value.slice(0,800))} rows={2} placeholder="Question IDs, completed chapter, notes, or assessment reference" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs"/></label><label className="mt-3 block text-xs text-slate-300">Reflection<textarea value={reflection} onChange={(e) => setReflection(e.target.value.slice(0,800))} rows={2} placeholder="What was completed? What remains?" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs"/></label><label className="mt-3 block text-xs text-slate-300">Next action<input value={nextAction} onChange={(e) => setNextAction(e.target.value.slice(0,240))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs"/></label><div className="mt-3 flex gap-2"><button disabled={busy} onClick={finish} className="rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950">Complete commitment</button><button onClick={() => setShowFinish(false)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs">Back</button></div></section>}
      {exitPrompt && session && activeStatus(session) && <section className="mt-4 rounded-xl border border-amber-500/25 bg-amber-950/20 p-4"><h3 className="text-sm font-semibold">Leave this commitment?</h3><p className="mt-1 text-[10px] leading-5 text-slate-300">Leaving does not automatically fail the session. You can pause it or choose to cancel with an optional reason.</p><label className="mt-3 block text-xs text-slate-300">Optional reason<textarea value={reflection} onChange={(e) => setReflection(e.target.value.slice(0,800))} rows={2} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs"/></label><div className="mt-3 flex flex-wrap gap-2"><button onClick={() => { setExitPrompt(false); onClose(); }} className="rounded-lg border border-slate-700 px-3 py-2 text-xs">Keep session running and close view</button><button onClick={() => void transition('paused')} className="rounded-lg border border-amber-400/30 px-3 py-2 text-xs text-amber-100">Pause and leave</button><button onClick={() => void transition('cancelled', { reflection })} className="rounded-lg border border-rose-400/30 px-3 py-2 text-xs text-rose-100">Cancel commitment</button><button onClick={() => setExitPrompt(false)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs">Stay</button></div></section>}
      {(error || technicalNotice) && <p role="alert" className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-950/20 p-3 text-xs text-amber-100"><CircleAlert size={14}/>{error || technicalNotice}</p>}
      <footer className="mt-5 flex justify-between border-t border-slate-800 pt-3"><span className="text-[10px] text-slate-500">Session state is owner-verified and resumes after refresh.</span><button onClick={onClose} className="text-[10px] text-slate-400 hover:text-white">Close panel</button></footer>
    </div>
    {workspaceTool && <><Suspense fallback={<div className="fixed inset-0 z-[9999] grid place-items-center bg-slate-950 text-sm text-slate-300">Opening your study workspace…</div>}><LockerWorkspace key={`${ownerId}:${workspaceTool}`} profile={profile} theme="dark" onSignIn={onSignIn} initialTool={workspaceTool === 'tracker' ? undefined : workspaceTool} initialFocusTool={workspaceTool === 'reader' ? undefined : workspaceTool} forceFocusMode onFocusExit={() => setWorkspaceTool(null)} focusExitLabel="Return to Study Locker" /></Suspense><div className="pointer-events-none fixed inset-x-3 top-3 z-[2147483647] flex justify-center"><div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-xl border border-emerald-300/30 bg-slate-950/95 px-3 py-2 text-xs text-emerald-100 shadow-xl"><span className="max-w-[65vw] truncate">{session ? `Study Locker · ${session.session_metadata.goal} · ${Math.floor(elapsedSeconds(session, now) / 60)} min active` : 'Study Locker · no active commitment'}</span><button type="button" onClick={() => setWorkspaceTool(null)} className="shrink-0 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[10px] text-slate-200 hover:bg-slate-800">Return to locker</button></div></div></>}
  </div>;
};
