import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, GraduationCap, AlertTriangle } from 'lucide-react';
import { AcademicProfile, AcademicCourseSelection, QBankTaxonomy, QBankQuestionPage } from '../../types';
import { qbankService } from '../../services/qbank';
import { academicService } from '../../services/academic';

interface Props {
  userId?: string;
  current: AcademicProfile | null;
  onClose: () => void;
  onSaved: (profile: AcademicProfile) => void;
}

const isTrackedExam = (name: string) => /^(midterm|mid|final|final exam)$/i.test(name.trim());

export const AcademicSetupModal: React.FC<Props> = ({ userId, current, onClose, onSaved }) => {
  const [taxonomy, setTaxonomy] = useState<QBankTaxonomy | null>(null);
  const [deptId, setDeptId] = useState<number | ''>(current?.departmentId ?? '');
  const [sessionId, setSessionId] = useState<number | ''>(current?.qbankSemesterId ?? '');
  const [batch, setBatch] = useState(current?.batch || '');
  const [section, setSection] = useState(current?.section || '');
  const [academicSemester, setAcademicSemester] = useState(current?.academicSemester || current?.curriculumSemester || '');
  const [academicSession, setAcademicSession] = useState(current?.academicSession || '');
  const [records, setRecords] = useState<QBankQuestionPage['items']>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    qbankService.getTaxonomy().then(setTaxonomy).catch((cause) => setError(cause?.message || 'Could not load the DIUQBank catalogue.'))
      .finally(() => setCatalogLoading(false));
  }, []);

  useEffect(() => {
    if (!deptId || !sessionId) { setRecords([]); return; }
    let active = true;
    setCatalogLoading(true);
    setError('');
    qbankService.getAllQuestions({ departmentId: Number(deptId), semesterId: Number(sessionId) })
      .then((items) => { if (active) setRecords(items); })
      .catch((cause) => { if (active) { setRecords([]); setError(cause?.message || 'Could not load papers for this DIUQBank session.'); } })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [deptId, sessionId]);

  const department = taxonomy?.departments.find((item) => item.id === deptId);
  const sessions = taxonomy?.semesters || [];
  const trackedRecords = records.filter((item) => isTrackedExam(item.examType?.name || ''));
  const courseRows = useMemo(() => {
    const map = new Map<number, { courseId: number; name: string; midterm: number; final: number; submissions: number }>();
    for (const item of trackedRecords) {
      const row = map.get(item.course.id) || { courseId: item.course.id, name: item.course.name, midterm: 0, final: 0, submissions: 0 };
      if (/^mid/i.test(item.examType.name)) row.midterm += 1;
      else if (/^final/i.test(item.examType.name)) row.final += 1;
      row.submissions += item.submissionCounts?.published || 0;
      map.set(item.course.id, row);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [trackedRecords]);

  const save = async () => {
    if (saving) return;
    if (!deptId || !sessionId || !taxonomy) {
      setError('Choose a DIUQBank department and exam session before saving.');
      return;
    }
    if (catalogLoading) {
      setError('Wait for the selected session’s real paper records to finish loading.');
      return;
    }
    if (error) return;
    setSaving(true);
    setError('');
    try {
      const courses: AcademicCourseSelection[] = courseRows.map((row) => ({
        courseId: row.courseId,
        name: row.name,
        departmentId: Number(deptId),
        curriculumSemester: academicSemester || undefined,
        addedAt: current?.courses.find((item) => item.courseId === row.courseId)?.addedAt || new Date().toISOString()
      }));
      const profile: AcademicProfile = {
        departmentId: Number(deptId),
        departmentName: department?.name || '',
        courses,
        batch: batch.trim(),
        section: section.trim(),
        academicSemester,
        curriculumSemester: academicSemester,
        academicSession: academicSession.trim(),
        qbankSemesterId: Number(sessionId),
        qbankSemesterName: sessions.find((item) => item.id === Number(sessionId))?.name || '',
        updatedAt: new Date().toISOString()
      };
      if (userId && userId !== 'guest') await academicService.saveProfileToCloud(profile, userId);
      academicService.saveProfile(profile, userId);
      onSaved(profile);
    } catch (cause: any) {
      setError(cause?.message || 'Could not save the academic profile.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-sm">
      <div className="w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400"><GraduationCap className="w-3.5 h-3.5" /> Academic Setup</div>
            <h3 className="text-base font-black text-white mt-1">Build your DIU paper tracker</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">Courses and exam slots are discovered from real DIUQBank records for the selected session.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!taxonomy && catalogLoading ? <div className="py-10 flex justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div> : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-[10px] font-mono uppercase text-slate-500">DIUQBank department
                  <select value={deptId} onChange={(event) => { setDeptId(event.target.value ? Number(event.target.value) : ''); setSessionId(''); setRecords([]); }} className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200">
                    <option value="">Select department…</option>{taxonomy?.departments.map((item) => <option key={item.id} value={item.id}>{item.shortName} — {item.name}</option>)}
                  </select>
                </label>
                <label className="text-[10px] font-mono uppercase text-slate-500">DIUQBank exam session
                  <select value={sessionId} onChange={(event) => setSessionId(event.target.value ? Number(event.target.value) : '')} disabled={!deptId} className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 disabled:opacity-50">
                    <option value="">Select session…</option>{sessions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className="text-[10px] font-mono uppercase text-slate-500">Batch (optional)<input value={batch} onChange={(event) => setBatch(event.target.value)} placeholder="e.g. 64" className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200" /></label>
                <label className="text-[10px] font-mono uppercase text-slate-500">Section (optional)<input value={section} onChange={(event) => setSection(event.target.value)} placeholder="e.g. A" className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200" /></label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-[10px] font-mono uppercase text-slate-500">Curriculum semester (optional; used only for your notes)
                  <select value={academicSemester} onChange={(event) => setAcademicSemester(event.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"><option value="">Not specified</option>{Array.from({ length: 15 }, (_, index) => <option key={index + 1} value={String(index + 1)}>Semester {index + 1}</option>)}</select>
                </label>
                <label className="text-[10px] font-mono uppercase text-slate-500">Current academic session (optional)<input value={academicSession} onChange={(event) => setAcademicSession(event.target.value)} placeholder="e.g. Fall 2026" className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200" /></label>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-800 text-xs font-semibold text-slate-300">Real Midterm and Final records {catalogLoading && <Loader2 className="inline w-3 h-3 animate-spin ml-1" />}</div>
                {courseRows.length ? <div className="divide-y divide-slate-800/70 max-h-56 overflow-y-auto">{courseRows.map((course) => <div key={course.courseId} className="flex items-center gap-3 px-3 py-2.5 text-xs"><span className="flex-1 text-slate-200">{course.name}</span><span className="text-slate-400">Mid {course.midterm}</span><span className="text-slate-400">Final {course.final}</span><span className="text-slate-500">{course.submissions} PDFs</span></div>)}</div> : <p className="p-4 text-xs text-slate-500">{deptId && sessionId && !catalogLoading ? 'No Midterm or Final paper records found for this department and session.' : 'Select a department and DIUQBank session to discover the real records.'}</p>}
              </div>
              <p className="text-[10px] text-slate-500">DIUQBank publishes exam sessions and paper records, but no department/batch/section curriculum mapping. This tracker includes all real Midterm and Final records found for the selected department and exam session. The optional curriculum-semester note does not filter papers.</p>
              {error && <p role="alert" className="text-xs text-rose-300 flex items-start gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</p>}
            </>
          )}
        </div>
        <div className="p-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[10px] text-slate-500">{courseRows.length} courses · {trackedRecords.length} unique exam records · {trackedRecords.reduce((sum, item) => sum + (item.submissionCounts?.published || 0), 0)} PDF attachments</span>
          <div className="flex gap-2"><button onClick={onClose} disabled={saving} className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 disabled:opacity-40">Cancel</button><button onClick={() => void save()} disabled={!deptId || !sessionId || saving || catalogLoading || Boolean(error)} className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold disabled:opacity-40 flex items-center gap-1.5">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save tracker</button></div>
        </div>
      </div>
    </div>, document.body
  );
};
