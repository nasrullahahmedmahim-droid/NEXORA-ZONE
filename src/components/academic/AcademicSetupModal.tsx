import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Plus, Trash2, Loader2, GraduationCap, CheckCircle2 } from 'lucide-react';
import { AcademicProfile, AcademicCourseSelection, QBankTaxonomy, QBankDepartment } from '../../types';
import { qbankService } from '../../services/qbank';
import { academicService } from '../../services/academic';

interface Props {
  userId?: string;
  current: AcademicProfile | null;
  onClose: () => void;
  onSaved: (p: AcademicProfile) => void;
}

export const AcademicSetupModal: React.FC<Props> = ({ userId, current, onClose, onSaved }) => {
  const [taxonomy, setTaxonomy] = useState<QBankTaxonomy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deptId, setDeptId] = useState<number | ''>(current?.departmentId ?? '');
  const [selected, setSelected] = useState<AcademicCourseSelection[]>(current?.courses ?? []);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    qbankService.getTaxonomy()
      .then(setTaxonomy)
      .catch((e) => setError(e?.message || 'Could not load DIUQBank catalogue'))
      .finally(() => setLoading(false));
  }, []);

  const dept: QBankDepartment | undefined = taxonomy?.departments.find((d) => d.id === deptId);
  const deptCourses = useMemo(() => {
    if (!taxonomy || !deptId) return [];
    const q = search.trim().toLowerCase();
    return taxonomy.courses
      .filter((c) => c.departmentId === deptId)
      .filter((c) => !q || c.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [taxonomy, deptId, search]);

  const isSelected = (courseId: number) => selected.some((c) => c.courseId === courseId);

  const addCourse = (courseId: number, name: string) => {
    if (isSelected(courseId) || !deptId) return;
    setSelected((prev) => [
      ...prev,
      { courseId, name, departmentId: Number(deptId), addedAt: new Date().toISOString() }
    ]);
  };

  const removeCourse = (courseId: number) => {
    setSelected((prev) => prev.filter((c) => c.courseId !== courseId));
  };

  const save = () => {
    if (!deptId || selected.length === 0) return;
    setSaving(true);
    const profile: AcademicProfile = {
      departmentId: Number(deptId),
      departmentName: dept?.name || '',
      courses: selected,
      curriculumSemester: current?.curriculumSemester,
      updatedAt: new Date().toISOString()
    };
    academicService.saveProfile(profile, userId);
    setSaving(false);
    onSaved(profile);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-sm">
      <div className="w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400">
              <GraduationCap className="w-3.5 h-3.5" /> Academic Setup
            </div>
            <h3 className="text-base font-black text-white mt-1">Build your academic tracker</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Courses are real DIUQBank catalogue entries — paper counts come from actual exam records.
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading ? (
            <div className="py-14 flex flex-col items-center gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="text-xs">Loading DIUQBank catalogue…</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">{error}</div>
          ) : (
            <>
              {/* Department */}
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Department</label>
                <select
                  value={deptId}
                  onChange={(e) => { setDeptId(e.target.value ? Number(e.target.value) : ''); setSearch(''); }}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                >
                  <option value="">Select your department…</option>
                  {taxonomy?.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.shortName} — {d.name}
                    </option>
                  ))}
                </select>
              </div>

              {deptId ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Course picker */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-mono uppercase text-slate-500 block">Add courses ({deptCourses.length} in {dept?.shortName})</label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search course name…"
                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/60">
                      {deptCourses.slice(0, 150).map((c) => {
                        const sel = isSelected(c.id);
                        return (
                          <button
                            key={c.id}
                            disabled={sel}
                            onClick={() => addCourse(c.id, c.name)}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[11px] transition-colors ${
                              sel ? 'text-slate-600 cursor-default' : 'text-slate-300 hover:bg-slate-800/60 cursor-pointer'
                            }`}
                          >
                            <span className="truncate">{c.name}</span>
                            {sel ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Plus className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
                          </button>
                        );
                      })}
                      {deptCourses.length === 0 && (
                        <div className="p-4 text-center text-[11px] text-slate-500">No courses match.</div>
                      )}
                    </div>
                  </div>

                  {/* Selected list */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-mono uppercase text-slate-500 block">My courses ({selected.length})</label>
                    <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/60">
                      {selected.length === 0 && (
                        <div className="p-4 text-center text-[11px] text-slate-500">No courses selected yet.</div>
                      )}
                      {selected.map((c) => (
                        <div key={c.courseId} className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-[11px] text-slate-200 truncate">{c.name}</span>
                          <button onClick={() => removeCourse(c.courseId)} className="p-1 text-slate-600 hover:text-red-400 cursor-pointer shrink-0">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Curriculum semester per course can be set later from the tracker card.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-xl border border-dashed border-slate-700 text-center text-xs text-slate-500">
                  Select a department to load its real course catalogue.
                </div>
              )}
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-3">
          <span className="text-[10px] text-slate-500">{selected.length} course{selected.length === 1 ? '' : 's'} selected</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 cursor-pointer">Cancel</button>
            <button
              onClick={save}
              disabled={!deptId || selected.length === 0 || saving}
              className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save academic plan
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
