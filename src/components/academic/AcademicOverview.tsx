import React, { useState, useEffect, useCallback } from 'react';
import { GraduationCap, Plus, Pencil, Loader2, BookOpen, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { UserProfile, AcademicProfile, SemesterPaperProgress } from '../../types';
import { academicService } from '../../services/academic';
import { qbankService } from '../../services/qbank';
import { AcademicSetupModal } from './AcademicSetupModal';

interface AcademicOverviewProps { profile: UserProfile; onOpenQBank?: () => void; }

export const AcademicOverview: React.FC<AcademicOverviewProps> = ({ profile, onOpenQBank }) => {
  const userId = profile?.id;
  const [academic, setAcademic] = useState<AcademicProfile | null>(null);
  const [progress, setProgress] = useState<SemesterPaperProgress | null>(null);
  const [loading, setLoading] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const saved = await academicService.loadProfile(userId);
      setAcademic(saved);
      if (!saved?.departmentId || !saved.qbankSemesterId) { setProgress(null); return; }
      const map = await academicService.buildStudentSemesterMap(saved, userId, true);
      setProgress(map);
    } catch (cause: any) {
      setError(cause?.message || 'Could not refresh academic progress.');
      setAcademic(academicService.getProfile(userId));
      setProgress(null);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (!detail?.userId || detail.userId === userId) void refresh();
    };
    window.addEventListener('storage', onChanged);
    window.addEventListener('nexora:academic-profile-changed', onChanged);
    window.addEventListener('nexora:academic-progress-changed', onChanged);
    window.addEventListener('nexora:account-data-restored', onChanged);
    return () => {
      window.removeEventListener('storage', onChanged);
      window.removeEventListener('nexora:academic-profile-changed', onChanged);
      window.removeEventListener('nexora:academic-progress-changed', onChanged);
      window.removeEventListener('nexora:account-data-restored', onChanged);
    };
  }, [refresh, userId]);

  const hasProfile = Boolean(academic?.departmentId && academic.qbankSemesterId);

  return (
    <section className="rounded-3xl border border-slate-800 bg-slate-900/60 backdrop-blur-md p-5 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400"><GraduationCap className="w-3.5 h-3.5" /><span>Academic Tracker</span></div>
          <h3 className="text-lg font-black text-white mt-1">Question Bank Progress</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {academic?.departmentName ? `${academic.departmentName} · ` : ''}{academic?.qbankSemesterName || 'Choose a DIUQBank session'}
            {academic?.batch ? ` · Batch ${academic.batch}` : ''}{academic?.section ? ` · Section ${academic.section}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasProfile && onOpenQBank && <button onClick={onOpenQBank} className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] font-semibold text-cyan-300 hover:border-cyan-500/40 flex items-center gap-1.5"><ExternalLink className="w-3 h-3" />Open Question Bank</button>}
          <button onClick={() => setShowSetup(true)} className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[11px] font-semibold hover:bg-cyan-500/25 flex items-center gap-1.5">{hasProfile ? <Pencil className="w-3 h-3" /> : <Plus className="w-3 h-3" />}{hasProfile ? 'Edit plan' : 'Set up tracker'}</button>
        </div>
      </div>

      {loading && <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-4 h-4 animate-spin text-cyan-400" />Loading the real DIUQBank paper map…</div>}
      {error && <div role="alert" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /><span>{error}</span></div>}

      {!hasProfile ? (
        <div className="p-6 rounded-2xl border border-dashed border-slate-700 text-center space-y-2"><BookOpen className="w-7 h-7 mx-auto text-slate-600" /><p className="text-sm font-bold text-slate-200">Track real DIUQBank papers</p><p className="text-xs text-slate-400 max-w-md mx-auto">Choose a DIUQBank department and historical exam session. NEXORA discovers courses and Midterm/Final paper records directly from that session.</p></div>
      ) : progress && (
        <>
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
            <div className="flex items-center justify-between text-xs mb-2"><span className="text-slate-300 font-medium">Session Question Bank Completion</span><span className="font-mono tabular-nums text-cyan-400 font-bold">{progress.solved} / {progress.eligible} papers · {progress.percent ?? 0}%</span></div>
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden"><div className="bg-gradient-to-r from-cyan-500 to-indigo-500 h-full transition-all duration-500" style={{ width: `${progress.percent ?? 0}%` }} /></div>
            <div className="flex flex-wrap gap-4 text-[10px] text-slate-400 mt-2"><span>Midterm {progress.midterm.solved}/{progress.midterm.eligible}</span><span>Final {progress.final.solved}/{progress.final.eligible}</span><span>{progress.remaining} remaining</span></div>
            <p className="text-[10px] text-slate-500 mt-2">Counts unique DIUQBank question records, not duplicate PDFs. Only explicitly marked Midterm/Final records count. Other exam types are excluded.</p>
          </div>
          {progress.courses.length ? <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{progress.courses.map((course) => (
            <div key={course.courseId} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2"><div className="text-sm font-bold text-white">{course.courseName}</div><div className="text-[10px] font-mono text-slate-500">DIUQBank #{course.courseId}</div></div>
              <div className="flex items-center justify-between text-[11px]"><span className="text-slate-400">{course.eligible} eligible records</span><span className="font-mono text-slate-300">{course.solved} solved · {course.remaining} left</span></div>
              <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden"><div className="bg-gradient-to-r from-cyan-500 to-sky-500 h-full transition-all duration-500" style={{ width: `${course.percent ?? 0}%` }} /></div>
              <div className="flex items-center justify-between text-[10px]"><span className="text-cyan-300 font-mono font-bold">{course.percent ?? 0}%</span><span className="text-slate-500">Mid {course.midterm.solved}/{course.midterm.eligible} · Final {course.final.solved}/{course.final.eligible}</span></div>
              <div className="flex gap-2">{course.papers.map((paper) => <span key={paper.paperKey} className={`text-[9px] px-1.5 py-0.5 rounded border ${paper.solved ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' : 'text-slate-400 border-slate-700'}`} title={`${paper.examTypeName} · ${paper.submissionCount} published PDFs`}>{paper.examTypeName}{paper.solved ? ' ✓' : ''}</span>)}</div>
            </div>
          ))}</div> : <div className="p-5 rounded-xl border border-dashed border-slate-700 text-center text-xs text-slate-400">No Midterm or Final records exist for this DIUQBank session yet. No missing papers were counted.</div>}
          {progress.complete && <p className="text-xs text-emerald-300 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />All eligible records in this session are marked solved.</p>}
        </>
      )}

      {showSetup && <AcademicSetupModal userId={userId} current={academic} onClose={() => setShowSetup(false)} onSaved={(saved) => { setAcademic(saved); setShowSetup(false); void refresh(); }} />}
    </section>
  );
};
