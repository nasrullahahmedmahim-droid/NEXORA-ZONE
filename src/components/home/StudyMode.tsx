import React, { useEffect, useMemo, useState } from 'react';
import { Pause, Play, Square, Timer } from 'lucide-react';
import { AcademicCourseSelection } from '../../types';
import { learningIntelligence } from '../../services/learningIntelligence';
import { storageService } from '../../services/storage';

const ACTIVITIES = ['Reading', 'Video learning', 'AI tutoring', 'MCQ practice', 'Past-paper solving', 'Revision', 'Flashcards', 'Assignment work'];

export const StudyMode: React.FC<{ userId: string }> = ({ userId }) => {
  const [courses, setCourses] = useState<AcademicCourseSelection[]>(() => storageService.getAcademicProfile(userId)?.courses || []);
  const [courseId, setCourseId] = useState('');
  const [topic, setTopic] = useState('');
  const [activityType, setActivityType] = useState(ACTIVITIES[0]);
  const [session, setSession] = useState(() => learningIntelligence.getIntentionalStudySessions().find((item) => item.status === 'running' || item.status === 'paused') || null);
  const [seconds, setSeconds] = useState(session?.activeSeconds || 0);
  const [lastActivity, setLastActivity] = useState(0);
  const [idlePaused, setIdlePaused] = useState(false);
  const [history, setHistory] = useState(() => learningIntelligence.getIntentionalStudySessions().filter((item) => item.studentId === userId && item.status === 'completed').slice(-5).reverse());
  const selectedCourse = useMemo(() => courses.find((course) => String(course.courseId) === courseId), [courses, courseId]);

  useEffect(() => {
    setSession(learningIntelligence.getIntentionalStudySessions().find((item) => item.studentId === userId && (item.status === 'running' || item.status === 'paused')) || null);
    setHistory(learningIntelligence.getIntentionalStudySessions().filter((item) => item.studentId === userId && item.status === 'completed').slice(-5).reverse());
  }, [userId]);

  useEffect(() => {
    const refresh = () => setCourses(storageService.getAcademicProfile(userId)?.courses || []);
    window.addEventListener('nexora:academic-profile-changed', refresh);
    return () => window.removeEventListener('nexora:academic-profile-changed', refresh);
  }, [userId]);

  useEffect(() => {
    if (!session || session.status !== 'running') return;
    let lastTick = Date.now();
    const tick = () => {
      const now = Date.now();
      setIdlePaused(document.visibilityState !== 'visible' || !lastActivity || now - lastActivity > 60_000);
      if (document.visibilityState === 'visible' && lastActivity > 0 && now - lastActivity <= 60_000) {
        const activeMs = Math.max(0, Math.min(now, lastActivity + 60_000) - Math.max(lastTick, lastActivity));
        const delta = Math.floor(activeMs / 1000);
        if (delta > 0) {
          learningIntelligence.addStudySeconds(session.id, delta);
          setSeconds((current) => current + delta);
        }
      }
      lastTick = now;
    };
    const activity = () => { if (document.visibilityState === 'visible') { setLastActivity(Date.now()); setIdlePaused(false); } };
    const interval = window.setInterval(tick, 10_000);
    const names: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    names.forEach((name) => window.addEventListener(name, activity, { passive: true }));
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      names.forEach((name) => window.removeEventListener(name, activity));
      document.removeEventListener('visibilitychange', tick);
      tick();
    };
  }, [session?.id, session?.status, lastActivity]);

  const start = () => {
    try {
      const next = learningIntelligence.startStudySession({
        studentId: userId,
        courseId: selectedCourse?.courseId,
        topicId: undefined,
        topic: topic.trim() || selectedCourse?.name || 'Independent study',
        activityType
      });
      setSession(next);
      setSeconds(0);
      setLastActivity(Date.now());
      setIdlePaused(false);
    } catch (error) { alert(error instanceof Error ? error.message : 'Could not start a study session.'); }
  };
  const pause = () => { if (!session) return; learningIntelligence.pauseStudySession(session.id); setSession({ ...session, status: 'paused' }); };
  const resume = () => { if (!session) return; learningIntelligence.resumeStudySession(session.id); setSession({ ...session, status: 'running' }); setLastActivity(Date.now()); setIdlePaused(false); };
  const finish = () => {
    if (!session) return;
    const completed = learningIntelligence.finishStudySession(session.id);
    if (completed && completed.activeSeconds >= 60) storageService.addStudySession({
      id: completed.id,
      courseId: completed.courseId ? String(completed.courseId) : undefined,
      courseCode: selectedCourse?.name,
      courseTitle: completed.courseTitle || 'Independent study',
      durationMinutes: Math.floor(completed.activeSeconds / 60),
      type: 'stopwatch', timestamp: completed.startedAt,
      notes: `Intentional study · ${completed.activityType} · ${completed.activeSeconds} active seconds`
    });
    setSession(null);
    setSeconds(0);
    setHistory(learningIntelligence.getIntentionalStudySessions().filter((item) => item.studentId === userId && item.status === 'completed').slice(-5).reverse());
  };
  const displayTime = `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return <section className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
    <header className="flex items-center gap-2"><Timer className="w-4 h-4 text-cyan-400" /><h2 className="text-sm font-bold text-slate-100">Intentional Study Mode</h2><span className="text-[10px] text-slate-500">Separate from website engagement</span></header>
    {!session ? <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
      <select value={courseId} onChange={(event) => setCourseId(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"><option value="">Independent study</option>{courses.map((course) => <option key={course.courseId} value={course.courseId}>{course.name}</option>)}</select>
      <input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Topic or chapter (optional)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200" />
      <select value={activityType} onChange={(event) => setActivityType(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200">{ACTIVITIES.map((activity) => <option key={activity}>{activity}</option>)}</select>
      <button onClick={start} className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950"><Play className="w-3.5 h-3.5" />Start study</button>
    </div> : <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-28 font-mono text-xl font-bold text-cyan-300">{displayTime}</div>
      <div className="flex-1 text-xs text-slate-300">{session.courseTitle || 'Independent study'} · {session.activityType}{session.status === 'paused' ? ' · Paused' : idlePaused ? ' · Idle (clock paused)' : ' · Running'}</div>
      {session.status === 'running' ? <button onClick={pause} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 px-3 py-2 text-xs text-amber-200"><Pause className="w-3.5 h-3.5" />Pause</button> : <button onClick={resume} className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 px-3 py-2 text-xs text-cyan-200"><Play className="w-3.5 h-3.5" />Resume</button>}
      <button onClick={finish} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs text-rose-200"><Square className="w-3.5 h-3.5" />Finish</button>
    </div>}
    <p className="text-[10px] text-slate-500">Time counts only while this tab is visible and recently active. An idle or hidden tab is paused automatically; only this explicit study session adds study time.</p>
    {history.length > 0 && <div className="border-t border-slate-800 pt-3"><h3 className="mb-2 text-[11px] font-semibold text-slate-300">Recent study sessions</h3><div className="space-y-1">{history.map((item) => <div key={item.id} className="flex justify-between gap-3 text-[10px] text-slate-400"><span className="truncate">{item.courseTitle} · {item.activityType}</span><span>{Math.floor(item.activeSeconds / 60)}m {item.activeSeconds % 60}s</span></div>)}</div></div>}
  </section>;
};
