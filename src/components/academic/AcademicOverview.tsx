import React, { useState, useEffect, useCallback } from 'react';
import { GraduationCap, Plus, Trash2, Pencil, Loader2, BookOpen, CheckCircle2, AlertTriangle } from 'lucide-react';
import { UserProfile, AcademicProfile, CoursePaperProgress } from '../../types';
import { academicService } from '../../services/academic';
import { qbankService } from '../../services/qbank';
import { storageService } from '../../services/storage';
import { AcademicSetupModal } from './AcademicSetupModal';

interface AcademicOverviewProps {
  profile: UserProfile;
  onOpenQBank?: () => void;
}

const CURRICULUM_SEMESTERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15'];

export const AcademicOverview: React.FC<AcademicOverviewProps> = ({ profile, onOpenQBank }) => {
  const userId = profile?.id;
  const [acadProfile, setAcadProfile] = useState<AcademicProfile | null>(null);
  const [progress, setProgress] = useState<CoursePaperProgress[]>([]);
  const [overall, setOverall] = useState<{ solved: number; available: number; percent: number | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [editSemesterFor, setEditSemesterFor] = useState<number | null>(null);
  const [semesterDraft, setSemesterDraft] = useState('');

  const refresh = useCallback(async () => {
    const p = academicService.getProfile(userId);
    setAcadProfile(p);
    if (!p || p.courses.length === 0) {
      setProgress([]);
      setOverall({ solved: 0, available: 0, percent: null });
      return;
    }
    setLoading(true);
    try {
      const rows = await Promise.all(p.courses.map((c) => academicService.courseProgress(c, userId)));
      setProgress(rows);
      setOverall(await academicService.overallProgress(p, userId));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    refresh();
    // refresh when solved records change elsewhere
    const onStorage = () => refresh();
    window.addEventListener('storage', onStorage);
    window.addEventListener('nexora:academic-profile-changed', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('nexora:academic-profile-changed', onStorage);
    };
  }, [refresh]);

  const removeCourse = (courseId: number) => {
    if (!acadProfile) return;
    const updated: AcademicProfile = {
      ...acadProfile,
      courses: acadProfile.courses.filter((c) => c.courseId !== courseId),
      updatedAt: new Date().toISOString()
    };
    academicService.saveProfile(updated, userId);
    setAcadProfile(updated);
    refresh();
  };

  const saveSemester = (courseId: number) => {
    if (!acadProfile) return;
    const updated: AcademicProfile = {
      ...acadProfile,
      courses: acadProfile.courses.map((c) =>
        c.courseId === courseId ? { ...c, curriculumSemester: semesterDraft || undefined } : c
      ),
      updatedAt: new Date().toISOString()
    };
    academicService.saveProfile(updated, userId);
    setAcadProfile(updated);
    setEditSemesterFor(null);
    refresh();
  };

  // Syllabus progress for matching curriculum course (best-effort name match)
  const syllabusPctFor = (courseName: string): number | null => {
    const courses = storageService.getCourses();
    const match = courses.find(
      (c) => c.isEnrolled && (c.title.toLowerCase() === courseName.toLowerCase() || c.code.toLowerCase() === courseName.toLowerCase())
    );
    if (!match) return null;
    const topics = match.chapters.flatMap((ch) => ch.topics);
    if (topics.length === 0) return null;
    return Math.round((topics.filter((t) => t.completed).length / topics.length) * 100);
  };

  const hasProfile = acadProfile && acadProfile.courses.length > 0;

  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-900/60 backdrop-blur-md p-5 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Academic Tracker</span>
          </div>
          <h3 className="text-lg font-black text-white mt-1">Question Bank Progress</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {acadProfile?.departmentName ? `${acadProfile.departmentName} · ` : ''}
            {hasProfile ? `${acadProfile!.courses.length} course${acadProfile!.courses.length === 1 ? '' : 's'} selected` : 'No academic profile yet'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasProfile && onOpenQBank && (
            <button onClick={onOpenQBank} className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] font-semibold text-cyan-300 hover:border-cyan-500/40 cursor-pointer">
              Open Question Bank
            </button>
          )}
          <button
            onClick={() => setShowSetup(true)}
            className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[11px] font-semibold hover:bg-cyan-500/25 cursor-pointer flex items-center gap-1.5"
          >
            {hasProfile ? <><Pencil className="w-3 h-3" /> Edit plan</> : <><Plus className="w-3 h-3" /> Set up my tracker</>}
          </button>
        </div>
      </div>

      {!hasProfile ? (
        <div className="p-6 rounded-2xl border border-dashed border-slate-700 text-center space-y-2">
          <BookOpen className="w-7 h-7 mx-auto text-slate-600" />
          <p className="text-sm font-bold text-slate-200">Welcome to your NEXORA Study Space</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Let's build your personal academic tracker — pick your real DIU department and courses to track actual DIUQBank exam papers.
          </p>
        </div>
      ) : (
        <>
          {/* Overall weighted progress */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-slate-300 font-medium">Overall Question Bank Completion</span>
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              ) : overall && overall.available > 0 ? (
                <span className="font-mono tabular-nums text-cyan-400 font-bold">
                  {overall.solved} / {overall.available} papers · {overall.percent}%
                </span>
              ) : (
                <span className="text-slate-500">No question papers available yet.</span>
              )}
            </div>
            {overall && overall.available > 0 && (
              <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-cyan-500 to-indigo-500 h-full transition-all duration-500"
                  style={{ width: `${overall.percent ?? 0}%` }}
                />
              </div>
            )}
            <p className="text-[10px] text-slate-500 mt-2">
              Weighted by real paper counts across your selected courses. Solved = papers you explicitly marked.
            </p>
          </div>

          {/* Course cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {acadProfile!.courses.map((c) => {
              const p = progress.find((x) => x.courseId === c.courseId);
              const sylPct = syllabusPctFor(c.name);
              return (
                <div key={c.courseId} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white leading-snug">{c.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                        DIUQBank course #{c.courseId}
                        {c.curriculumSemester ? ` · Sem ${c.curriculumSemester}` : ''}
                      </div>
                    </div>
                    <button onClick={() => removeCourse(c.courseId)} className="p-1 text-slate-600 hover:text-red-400 cursor-pointer shrink-0" title="Remove course">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {loading && !p ? (
                    <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  ) : p ? (
                    <>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">
                          {p.available} paper{p.available === 1 ? '' : 's'} available
                        </span>
                        <span className="font-mono text-slate-300">
                          {p.solved} solved · {p.remaining} left
                        </span>
                      </div>
                      {p.available > 0 ? (
                        <>
                          <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                            <div className="bg-gradient-to-r from-cyan-500 to-sky-500 h-full transition-all duration-500" style={{ width: `${p.percent}%` }} />
                          </div>
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-cyan-300 font-mono font-bold">{p.percent}% QB completion</span>
                            {sylPct !== null && (
                              <span className="text-slate-500">Syllabus: {sylPct}%</span>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-[10px] text-slate-500 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> No question papers available yet.
                        </p>
                      )}
                    </>
                  ) : null}

                  <div className="flex items-center gap-2 pt-1">
                    {editSemesterFor === c.courseId ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={semesterDraft}
                          onChange={(e) => setSemesterDraft(e.target.value)}
                          className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] text-slate-200"
                        >
                          <option value="">Sem…</option>
                          {CURRICULUM_SEMESTERS.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button onClick={() => saveSemester(c.courseId)} className="text-[10px] text-cyan-400 font-bold cursor-pointer">Save</button>
                        <button onClick={() => setEditSemesterFor(null)} className="text-[10px] text-slate-500 cursor-pointer">✕</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => { setEditSemesterFor(c.courseId); setSemesterDraft(c.curriculumSemester || ''); }}
                        className="text-[10px] text-slate-500 hover:text-cyan-400 cursor-pointer"
                      >
                        {c.curriculumSemester ? `Sem ${c.curriculumSemester}` : '+ curriculum semester'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {showSetup && (
        <AcademicSetupModal
          userId={userId}
          current={acadProfile}
          onClose={() => setShowSetup(false)}
          onSaved={(p) => {
            setAcadProfile(p);
            setShowSetup(false);
            refresh();
          }}
        />
      )}
    </div>
  );
};
