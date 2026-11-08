import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { CheckCircle2, Circle, Loader2, Search, GraduationCap, AlertTriangle } from 'lucide-react';
import { AcademicProfile, QBankTaxonomy, SemesterPaperProgress } from '../../types';
import { qbankService } from '../../services/qbank';
import { academicService } from '../../services/academic';
import { learningIntelligence } from '../../services/learningIntelligence';

interface Props { userId?: string; }
const blankProfile = (): AcademicProfile => ({ departmentId: null, departmentName: '', courses: [], curriculumSemester: '', updatedAt: new Date().toISOString() });

export const CurriculumPlanner: React.FC<Props> = ({ userId }) => {
  const [taxonomy, setTaxonomy] = useState<QBankTaxonomy | null>(null);
  const [academic, setAcademic] = useState<AcademicProfile>(() => academicService.getProfile(userId) || blankProfile());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paperProgress, setPaperProgress] = useState<SemesterPaperProgress | null>(null);
  const [search, setSearch] = useState('');

  const refreshAcademic = useCallback(async () => {
    try {
      const saved = await academicService.loadProfile(userId) || blankProfile();
      setAcademic(saved);
      if (saved.departmentId && saved.qbankSemesterId) {
        setPaperProgress(await academicService.buildStudentSemesterMap(saved, userId, true));
      } else setPaperProgress(null);
    } catch (cause: any) { setError(cause?.message || 'Could not load saved academic tracker.'); }
  }, [userId]);

  useEffect(() => { void refreshAcademic(); }, [refreshAcademic]);
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (!detail?.userId || detail.userId === userId) void refreshAcademic();
    };
    window.addEventListener('nexora:academic-progress-changed', onChange);
    window.addEventListener('nexora:academic-profile-changed', onChange);
    window.addEventListener('nexora:account-data-restored', onChange);
    return () => {
      window.removeEventListener('nexora:academic-progress-changed', onChange);
      window.removeEventListener('nexora:academic-profile-changed', onChange);
      window.removeEventListener('nexora:account-data-restored', onChange);
    };
  }, [refreshAcademic, userId]);
  useEffect(() => {
    let active = true;
    qbankService.getTaxonomy().then((data) => { if (active) setTaxonomy(data); })
      .catch((err) => { if (active) setError(err?.message || 'Could not load the DIU course catalogue.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const department = taxonomy?.departments.find((item) => item.id === academic.departmentId);
  const courses = useMemo(() => taxonomy?.courses.filter((course) => course.departmentId === academic.departmentId)
    .filter((course) => !search.trim() || course.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name)) || [], [taxonomy, academic.departmentId, search]);
  const completed = academic.courses.filter((course) => course.completed).length;
  const percent = academic.courses.length ? Math.round(completed / academic.courses.length * 100) : 0;

  const save = (next: AcademicProfile) => {
    const normalized = { ...next, updatedAt: new Date().toISOString() };
    setAcademic(normalized);
    academicService.saveProfile(normalized, userId);
    window.dispatchEvent(new Event('nexora:academic-profile-changed'));
  };
  const setDepartment = (id: number | null) => {
    const item = taxonomy?.departments.find((entry) => entry.id === id);
    save({
      ...academic,
      departmentId: id,
      departmentName: item?.name || '',
      courses: academic.departmentId === id ? academic.courses : [],
      qbankSemesterId: academic.departmentId === id ? academic.qbankSemesterId : null,
      qbankSemesterName: academic.departmentId === id ? academic.qbankSemesterName : ''
    });
  };
  const togglePlan = (courseId: number, name: string) => {
    const exists = academic.courses.some((course) => course.courseId === courseId);
    const nextCourses = exists ? academic.courses.filter((course) => course.courseId !== courseId) : [
      ...academic.courses,
      { courseId, name, departmentId: Number(academic.departmentId), curriculumSemester: academic.curriculumSemester, addedAt: new Date().toISOString(), completed: false }
    ];
    save({ ...academic, courses: nextCourses });
  };
  const toggleComplete = (courseId: number) => {
    const course = academic.courses.find((item) => item.courseId === courseId);
    const completedNow = !course?.completed;
    save({ ...academic, courses: academic.courses.map((item) => item.courseId === courseId ? { ...item, completed: completedNow } : item) });
    if (course) learningIntelligence.recordEvent({ studentId: userId || 'guest', eventType: 'course_self_reported_complete', courseId, module: 'curriculum', metadata: { completed: completedNow, selfReported: true } });
  };

  return (
    <section className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2 text-cyan-300"><GraduationCap className="w-5 h-5" /><h2 className="font-bold text-base text-slate-100">My Curriculum Plan</h2></div>
          <p className="mt-1 text-xs text-slate-400">Choose your department, semester, and courses from the DIU catalogue. Mark courses complete to update progress.</p>
        </div>
        <div className="min-w-44 text-right"><div className="text-xs text-slate-400">{paperProgress ? 'Question Bank papers' : 'Course completion'}</div><div className="font-mono font-bold text-cyan-300">{paperProgress ? `${paperProgress.solved} / ${paperProgress.eligible} (${paperProgress.percent ?? '—'}%)` : `${completed} / ${academic.courses.length} (${percent}%)`}</div></div>
      </header>

      {paperProgress && <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2.5 text-xs text-slate-300"><div className="flex justify-between gap-2"><span>{paperProgress.qbankSemesterName} · {paperProgress.courses.length} courses · {paperProgress.eligible} unique eligible papers</span><span>{paperProgress.remaining} remaining</span></div><div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-cyan-400 transition-all" style={{ width: `${paperProgress.percent ?? 0}%` }} /></div><div className="mt-1 text-[10px] text-slate-500">Midterm {paperProgress.midterm.solved}/{paperProgress.midterm.eligible} · Final {paperProgress.final.solved}/{paperProgress.final.eligible} · Updated from the shared Question Bank progress records.</div></div>}
      {academic.departmentId && academic.qbankSemesterId && !paperProgress && !error && <p className="text-[11px] text-amber-300 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />Paper catalog or saved progress is unavailable; no completion percentage is shown.</p>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="text-[11px] text-slate-400">Department
          <select disabled={loading || !taxonomy} value={academic.departmentId ?? ''} onChange={(event) => setDepartment(Number(event.target.value) || null)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200">
            <option value="">{loading ? 'Loading catalogue…' : 'Choose department'}</option>
            {taxonomy?.departments.map((item) => <option key={item.id} value={item.id}>{item.shortName} — {item.name}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-slate-400">Your current semester
          <select value={academic.curriculumSemester || ''} onChange={(event) => save({ ...academic, curriculumSemester: event.target.value, courses: academic.courses.map((course) => ({ ...course, curriculumSemester: event.target.value })) })} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200">
            <option value="">Choose semester</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={String(i + 1)}>Semester {i + 1}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-slate-400">Find a course
          <span className="mt-1 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3"><Search className="w-3.5 h-3.5 text-slate-500" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search catalogue" className="min-w-0 flex-1 bg-transparent py-2 text-xs text-slate-200 outline-none" /></span>
        </label>
      </div>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      {loading && <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-4 h-4 animate-spin" />Loading real DIU courses…</div>}
      {taxonomy && academic.departmentId && <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden">
          <h3 className="px-3 py-2 text-xs font-semibold text-slate-300 border-b border-slate-800">Catalogue courses · {department?.shortName} ({courses.length})</h3>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
            {courses.map((course) => {
              const checked = academic.courses.some((item) => item.courseId === course.id);
              return <label key={course.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2.5 hover:bg-slate-900/70 text-xs text-slate-200"><input type="checkbox" checked={checked} onChange={() => togglePlan(course.id, course.name)} className="accent-cyan-400" /><span className="flex-1">{course.name}</span><span className="text-[10px] text-slate-500">{course.publishedCount ?? 0} papers</span></label>;
            })}
            {!courses.length && <p className="p-3 text-xs text-slate-500">No catalogue courses match.</p>}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden">
          <h3 className="px-3 py-2 text-xs font-semibold text-slate-300 border-b border-slate-800">My selected courses ({academic.courses.length})</h3>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
            {academic.courses.map((course) => <div key={course.courseId} className="flex items-center gap-2.5 px-3 py-2.5 text-xs">
              <button type="button" onClick={() => toggleComplete(course.courseId)} aria-label={`${course.completed ? 'Mark incomplete' : 'Mark complete'}: ${course.name}`} className="text-cyan-300">{course.completed ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Circle className="w-4 h-4" />}</button>
              <span className={`flex-1 ${course.completed ? 'text-slate-500 line-through' : 'text-slate-200'}`}>{course.name}</span>
              <span className="text-[10px] text-slate-500">{course.curriculumSemester ? `Sem ${course.curriculumSemester}` : 'No semester'}</span>
            </div>)}
            {!academic.courses.length && <p className="p-3 text-xs text-slate-500">Select courses on the left to build your plan.</p>}
          </div>
        </div>
      </div>}
      {taxonomy && !academic.departmentId && <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-400">Choose your department to load its actual course catalogue.</p>}
      {taxonomy && <p className="text-[10px] text-slate-500">Catalogue lists real DIUQBank courses. It does not publish curriculum-semester mappings, so choose the courses that match your semester yourself.</p>}
    </section>
  );
};
