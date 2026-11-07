import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CalendarDays,
  Clock,
  MapPin,
  User,
  Bell,
  BellOff,
  Download,
  AlertTriangle,
  Loader2,
  GraduationCap,
  Plus,
  Trash2,
  BookOpen,
  ChevronRight,
  RefreshCw,
  Timer,
  CalendarPlus,
  CheckCircle2
} from 'lucide-react';
import {
  RoutineDepartment,
  RoutineSectionIndex,
  RoutineEntry,
  RoutineSelection,
  PersonalExam,
  StudyBlock,
  UserProfile
} from '../../types';
import { routineService, ROUTINE_SOURCE, WEEKDAYS } from '../../services/routine';
import { storageService } from '../../services/storage';

interface RoutineViewProps {
  profile: UserProfile;
  is24Hour?: boolean;
}

type RoutineTab = 'today' | 'week' | 'planner';

export const RoutineView: React.FC<RoutineViewProps> = ({ profile, is24Hour = false }) => {
  const userId = profile?.id;

  const [departments, setDepartments] = useState<RoutineDepartment[]>([]);
  const [index, setIndex] = useState<RoutineSectionIndex[]>([]);
  const [meta, setMeta] = useState<any>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [deptCode, setDeptCode] = useState<string>('');
  const [batchFilter, setBatchFilter] = useState<string>('');
  const [sectionFilter, setSectionFilter] = useState<string>('');
  const [selection, setSelection] = useState<RoutineSelection | null>(null);

  const [entries, setEntries] = useState<RoutineEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<RoutineSectionIndex | undefined>();

  const [tab, setTab] = useState<RoutineTab>('today');
  const [now, setNow] = useState(new Date());

  // Personal data
  const [personalExams, setPersonalExams] = useState<PersonalExam[]>([]);
  const [studyBlocks, setStudyBlocks] = useState<StudyBlock[]>([]);
  const [showExamForm, setShowExamForm] = useState(false);
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [remindersOn, setRemindersOn] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>('default');

  // Exam form
  const [examForm, setExamForm] = useState({ title: '', courseCode: '', courseName: '', date: '', startTime: '', endTime: '', room: '', notes: '' });
  // Study block form
  const [blockForm, setBlockForm] = useState({ label: '', dayOfWeek: 1, startTime: '18:00', endTime: '20:00' });

  // ---------- Load static data ----------
  useEffect(() => {
    let cancelled = false;
    setLoadingMeta(true);
    Promise.all([
      routineService.getDepartments(),
      routineService.getSectionIndex(),
      fetch('/diu-routine/meta.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)
    ])
      .then(([depts, idx, m]) => {
        if (cancelled) return;
        setDepartments(depts);
        setIndex(idx);
        setMeta(m);
        setMetaError(null);
      })
      .catch((e) => !cancelled && setMetaError(e?.message || 'Could not load routine data'))
      .finally(() => !cancelled && setLoadingMeta(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // Restore saved selection
  useEffect(() => {
    const saved = routineService.getSelection(userId);
    if (saved) {
      setSelection(saved);
      setDeptCode(saved.deptCode);
      const sec = index.find((s) => s.tag === saved.tag);
      if (sec) {
        setBatchFilter(sec.batch);
        setSectionFilter(sec.section);
      } else {
        setSectionFilter('');
      }
    }
    setPersonalExams(routineService.getPersonalExams(userId));
    setStudyBlocks(routineService.getStudyBlocks(userId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, index.length > 0]);

  // Tick clock every 30s for countdowns
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  // Sections cascade
  const deptSections = useMemo(
    () => index.filter((s) => s.deptCode === deptCode.toUpperCase()),
    [index, deptCode]
  );
  const batches = useMemo(
    () => Array.from(new Set(deptSections.map((s) => `${s.batch}|${s.semester ?? ''}|${s.batchYear ?? ''}`))).sort().reverse(),
    [deptSections]
  );
  const batchSections = useMemo(() => {
    if (!batchFilter) return deptSections;
    const [b, sem, yr] = batchFilter.split('|');
    return deptSections.filter(
      (s) => s.batch === b && String(s.semester ?? '') === sem && String(s.batchYear ?? '') === yr
    );
  }, [deptSections, batchFilter]);

  const pickSection = async (sec: RoutineSectionIndex) => {
    const sel: RoutineSelection = {
      deptCode: sec.deptCode,
      tag: sec.tag,
      label: `${sec.deptCode} · Batch ${sec.batch}${sec.batchYear ? ` (${sec.batchYear})` : ''} · Section ${sec.section}`
    };
    setSelection(sel);
    routineService.saveSelection(sel, userId);
    setSectionFilter(sec.section);
    setEntriesLoading(true);
    setEntriesError(null);
    try {
      const { entries: e, section } = await routineService.getEntriesForSelection(sel);
      setEntries(e);
      setActiveSection(section);
    } catch (err: any) {
      setEntriesError(err?.message || 'Failed to load routine');
      setEntries([]);
    } finally {
      setEntriesLoading(false);
    }
  };

  // If selection restored before index loaded, fetch entries once
  useEffect(() => {
    if (selection && entries.length === 0 && !entriesLoading && index.length > 0) {
      const sec = index.find((s) => s.tag === selection.tag);
      if (sec && sec.entryCount > 0) pickSection(sec);
      else if (sec) {
        setActiveSection(sec);
        setEntries([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // ---------- Derived schedule data ----------
  const todayIdx = routineService.todayIndex(now);
  const todayEntries = useMemo(() => routineService.entriesForWeekday(entries, todayIdx), [entries, todayIdx]);
  const current = useMemo(() => routineService.currentClasses(entries, now), [entries, now]);
  const next = useMemo(() => routineService.nextClass(entries, now), [entries, now]);
  const conflicts = useMemo(() => routineService.detectConflicts(entries), [entries]);
  const studyConflicts = useMemo(() => routineService.detectStudyConflicts(entries, studyBlocks), [entries, studyBlocks]);

  const upcomingExams = useMemo(() => {
    const todayStr = now.toISOString().slice(0, 10);
    return personalExams
      .filter((e) => e.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
  }, [personalExams, now]);

  // ---------- Reminders ----------
  useEffect(() => {
    if (typeof Notification === 'undefined') {
      setNotifPermission('unsupported');
      return;
    }
    setNotifPermission(Notification.permission);
  }, []);

  const notifiedRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!remindersOn || notifPermission !== 'granted') return;
    const check = () => {
      const nowD = new Date();
      const mins = nowD.getHours() * 60 + nowD.getMinutes();
      for (const e of routineService.entriesForWeekday(entries, routineService.todayIndex(nowD))) {
        if (e.s == null) continue;
        const key = `${e.c}-${e.w}-${e.s}-${nowD.toDateString()}`;
        // notify 10 minutes before class
        if (e.s - mins <= 10 && e.s - mins > 0 && !notifiedRef.current.has(key)) {
          notifiedRef.current.add(key);
          new Notification('Class starting soon', {
            body: `${e.c} — ${e.t} at ${routineService.formatMinutes(e.s)}${e.r ? `, Room ${e.r}` : ''}`
          });
        }
      }
    };
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, [remindersOn, notifPermission, entries]);

  const enableReminders = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') setRemindersOn(true);
  };

  // ---------- Personal data mutations ----------
  const addExam = () => {
    if (!examForm.title.trim() || !examForm.date) return;
    const exam: PersonalExam = {
      id: `exam_${Date.now()}`,
      title: examForm.title.trim(),
      courseCode: examForm.courseCode.trim() || undefined,
      courseName: examForm.courseName.trim() || undefined,
      date: examForm.date,
      startTime: examForm.startTime || undefined,
      endTime: examForm.endTime || undefined,
      room: examForm.room.trim() || undefined,
      notes: examForm.notes.trim() || undefined,
      createdAt: new Date().toISOString()
    };
    const list = [exam, ...personalExams];
    setPersonalExams(list);
    routineService.savePersonalExams(list, userId);
    setExamForm({ title: '', courseCode: '', courseName: '', date: '', startTime: '', endTime: '', room: '', notes: '' });
    setShowExamForm(false);
  };

  const removeExam = (id: string) => {
    const list = personalExams.filter((e) => e.id !== id);
    setPersonalExams(list);
    routineService.savePersonalExams(list, userId);
  };

  const timeToMin = (t: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) return null;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  };

  const addBlock = () => {
    const s = timeToMin(blockForm.startTime);
    const e = timeToMin(blockForm.endTime);
    if (!blockForm.label.trim() || s == null || e == null || e <= s) return;
    const block: StudyBlock = {
      id: `blk_${Date.now()}`,
      label: blockForm.label.trim(),
      dayOfWeek: blockForm.dayOfWeek,
      startMin: s,
      endMin: e,
      createdAt: new Date().toISOString()
    };
    const list = [...studyBlocks, block];
    setStudyBlocks(list);
    routineService.saveStudyBlocks(list, userId);
    setBlockForm({ label: '', dayOfWeek: 1, startTime: '18:00', endTime: '20:00' });
    setShowBlockForm(false);
  };

  const removeBlock = (id: string) => {
    const list = studyBlocks.filter((b) => b.id !== id);
    setStudyBlocks(list);
    routineService.saveStudyBlocks(list, userId);
  };

  const fmtCountdown = (target: Date): string => {
    const diff = target.getTime() - now.getTime();
    if (diff <= 0) return 'now';
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const d = Math.floor(diff / 86400000);
    if (d > 0) return `${d}d ${h % 24}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  };

  const dayLabel = (offset: number) =>
    offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : WEEKDAYS[(todayIdx + offset) % 7];

  // ---------- Render ----------
  const renderEntry = (e: RoutineEntry, highlight = false) => (
    <div
      key={`${e.c}-${e.w}-${e.s}-${e.t}`}
      className={`p-3 rounded-xl border transition-colors ${
        highlight
          ? 'bg-cyan-500/10 border-cyan-500/40'
          : 'bg-slate-950/60 border-slate-800'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[11px] font-bold text-cyan-300">{e.c}</span>
            {highlight && (
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-mono uppercase">Now</span>
            )}
          </div>
          <div className="text-xs font-semibold text-slate-200 mt-0.5 leading-snug">{e.t}</div>
          <div className="text-[10px] text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {routineService.formatMinutes(e.s, is24Hour)} – {routineService.formatMinutes(e.e, is24Hour)}
            </span>
            {e.f && (
              <span className="flex items-center gap-1">
                <User className="w-3 h-3" /> {e.f}
              </span>
            )}
            {e.r && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" /> Room {e.r}{e.b ? ` · ${e.b}` : ''}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400">
            <CalendarDays className="w-3.5 h-3.5" />
            <span>My DIU Routine</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-1">Class Schedule</h2>
          <p className="text-xs text-slate-400 mt-1">
            Official DIU routine data via{' '}
            <a href={ROUTINE_SOURCE.repo} target="_blank" rel="noreferrer" className="text-cyan-400 hover:underline">
              diu-routine
            </a>{' '}
            · source {ROUTINE_SOURCE.name}
            {meta?.departmentsUpdatedAt && (
              <> · data updated {new Date(meta.departmentsUpdatedAt).toLocaleDateString()}</>
            )}
          </p>
        </div>
        {selection && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => routineService.exportWeekToICS(entries, selection.label)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] font-semibold text-slate-300 hover:text-white hover:border-cyan-500/40 flex items-center gap-1.5 cursor-pointer"
              title="Download .ics for Google Calendar import"
            >
              <CalendarPlus className="w-3.5 h-3.5" /> Google Cal (.ics)
            </button>
          </div>
        )}
      </div>

      {metaError && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {metaError}
        </div>
      )}

      {/* Section picker */}
      <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Department</label>
            <select
              value={deptCode}
              onChange={(e) => {
                setDeptCode(e.target.value);
                setBatchFilter('');
                setSectionFilter('');
                setSelection(null);
                setEntries([]);
              }}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
            >
              <option value="">Select department…</option>
              {departments.map((d) => (
                <option key={d.id} value={d.code}>
                  {d.code} — {d.name}
                  {d.routineVersion ? ` (v${d.routineVersion})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Batch / Semester</label>
            <select
              value={batchFilter}
              onChange={(e) => {
                setBatchFilter(e.target.value);
                setSectionFilter('');
                setSelection(null);
                setEntries([]);
              }}
              disabled={!deptCode}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60 disabled:opacity-40"
            >
              <option value="">{deptCode ? 'Select batch…' : 'Pick a department first'}</option>
              {batches.map((b) => {
                const [name, sem, yr] = b.split('|');
                return (
                  <option key={b} value={b}>
                    {name}
                    {yr ? ` (${yr})` : ''}
                    {sem ? ` · Sem ${sem}` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Section</label>
            <select
              value={sectionFilter}
              onChange={(e) => {
                const sec = batchSections.find((s) => s.section === e.target.value);
                if (sec) pickSection(sec);
              }}
              disabled={!batchFilter}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60 disabled:opacity-40"
            >
              <option value="">{batchFilter ? 'Select section…' : 'Pick a batch first'}</option>
              {batchSections.map((s) => (
                <option key={s.tag} value={s.section}>
                  Section {s.section} {s.entryCount === 0 ? '(no routine published)' : `· ${s.entryCount} classes/wk`}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selection && (
          <div className="flex items-center justify-between pt-1">
            <div className="text-[11px] text-slate-300 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {selection.label}
              {activeSection?.entryCount === 0 && (
                <span className="text-amber-400 font-normal">— no routine published for this section yet</span>
              )}
            </div>
            <button
              onClick={() => {
                setSelection(null);
                routineService.saveSelection(null, userId);
                setEntries([]);
                setDeptCode('');
                setBatchFilter('');
                setSectionFilter('');
              }}
              className="text-[11px] text-slate-500 hover:text-red-400 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {loadingMeta && (
        <div className="py-10 flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
          <span className="text-xs">Loading DIU routine catalog…</span>
        </div>
      )}

      {/* Conflicts banner */}
      {conflicts.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">{conflicts.length} schedule conflict{conflicts.length > 1 ? 's' : ''} detected</span> in the published routine data (overlapping class times). Verify with your department office.
          </div>
        </div>
      )}

      {selection && !loadingMeta && (
        <>
          {/* Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold w-fit">
            {([
              { id: 'today', label: "Today's Classes", icon: CalendarDays },
              { id: 'week', label: 'Weekly Timetable', icon: BookOpen },
              { id: 'planner', label: 'Planner & Tools', icon: Timer }
            ] as const).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                    tab === t.id ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {entriesLoading ? (
            <div className="py-14 flex flex-col items-center gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="text-xs">Loading your section routine…</span>
            </div>
          ) : entriesError ? (
            <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs text-center">
              {entriesError}
            </div>
          ) : tab === 'today' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* Today list */}
              <div className="lg:col-span-2 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">
                    {WEEKDAYS[todayIdx]}'s Schedule
                  </h3>
                  <span className="text-[10px] font-mono text-slate-500">{now.toLocaleDateString()}</span>
                </div>
                {todayEntries.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-slate-500 text-xs">
                    No classes scheduled today (or none published for this section).
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {todayEntries.map((e) =>
                      renderEntry(e, current.some((c) => c.c === e.c && c.s === e.s && c.t === e.t))
                    )}
                  </div>
                )}
              </div>

              {/* Next class + reminders sidebar */}
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-gradient-to-br from-cyan-500/10 to-indigo-500/10 border border-cyan-500/30">
                  <div className="text-[10px] font-mono uppercase text-cyan-400 flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5" /> Next class
                  </div>
                  {next ? (
                    <>
                      <div className="mt-2 text-lg font-black text-white leading-tight">
                        {next.entry.c} — {next.entry.t}
                      </div>
                      <div className="text-[11px] text-slate-300 mt-1">
                        {dayLabel(next.dayOffset)} · {routineService.formatMinutes(next.entry.s, is24Hour)}
                        {next.entry.r ? ` · Room ${next.entry.r}` : ''}
                      </div>
                      <div className="mt-2 text-2xl font-black font-mono text-cyan-300">
                        {fmtCountdown(next.startsAt)}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        starts {next.startsAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400 mt-2">No upcoming classes found in the published data.</p>
                  )}
                </div>

                {/* Reminders */}
                <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      {remindersOn ? <Bell className="w-3.5 h-3.5 text-cyan-400" /> : <BellOff className="w-3.5 h-3.5 text-slate-500" />}
                      Class reminders
                    </span>
                    {remindersOn ? (
                      <button onClick={() => setRemindersOn(false)} className="text-[10px] text-slate-400 hover:text-white cursor-pointer">Off</button>
                    ) : (
                      <button
                        onClick={enableReminders}
                        disabled={notifPermission === 'unsupported' || notifPermission === 'denied'}
                        className="text-[10px] text-cyan-400 hover:underline cursor-pointer disabled:opacity-40 disabled:no-underline"
                      >
                        {notifPermission === 'denied' ? 'Blocked in browser' : notifPermission === 'unsupported' ? 'Unsupported' : 'Enable'}
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    Browser notifications 10 minutes before each class while NEXORA is open.
                  </p>
                </div>

                {/* Upcoming exams */}
                <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-amber-400" /> Upcoming exams
                    </span>
                    <button onClick={() => setShowExamForm(!showExamForm)} className="text-[10px] text-cyan-400 hover:underline cursor-pointer flex items-center gap-0.5">
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                  {upcomingExams.length === 0 && !showExamForm && (
                    <p className="text-[10px] text-slate-500">No exams added yet — DIU doesn't publish a public exam timetable here, so add your own.</p>
                  )}
                  {upcomingExams.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-slate-200 truncate">{ex.title}</div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(ex.date + 'T00:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                          {ex.startTime ? ` · ${ex.startTime}` : ''}
                          {ex.room ? ` · ${ex.room}` : ''}
                        </div>
                      </div>
                      <button onClick={() => removeExam(ex.id)} className="p-1 text-slate-600 hover:text-red-400 cursor-pointer shrink-0">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : tab === 'week' ? (
            <div className="space-y-4">
              {/* Desktop week grid */}
              <div className="hidden md:grid grid-cols-7 gap-2">
                {WEEKDAYS.map((name, d) => {
                  const dayEntries = routineService.entriesForWeekday(entries, d);
                  const isToday = d === todayIdx;
                  return (
                    <div
                      key={name}
                      className={`rounded-2xl border p-2.5 space-y-2 min-h-[180px] ${
                        isToday ? 'bg-cyan-500/5 border-cyan-500/40' : 'bg-slate-900/60 border-slate-800'
                      }`}
                    >
                      <div className={`text-[10px] font-mono font-bold uppercase text-center py-1 rounded-lg ${isToday ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 bg-slate-950'}`}>
                        {name.slice(0, 3)}
                        {isToday ? ' ·' : ''}
                      </div>
                      {dayEntries.length === 0 ? (
                        <div className="text-[10px] text-slate-600 text-center py-4">—</div>
                      ) : (
                        dayEntries.map((e) => (
                          <div key={`${e.c}-${e.s}-${e.t}`} className="p-1.5 rounded-lg bg-slate-950 border border-slate-800">
                            <div className="font-mono text-[9px] font-bold text-cyan-300">{e.c}</div>
                            <div className="text-[9px] text-slate-300 leading-tight mt-0.5 line-clamp-2">{e.t}</div>
                            <div className="text-[8px] text-slate-500 mt-0.5">
                              {routineService.formatMinutes(e.s, is24Hour)}
                              {e.r ? ` · R${e.r}` : ''}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Mobile week list */}
              <div className="md:hidden space-y-3">
                {WEEKDAYS.map((name, d) => {
                  const dayEntries = routineService.entriesForWeekday(entries, d);
                  if (dayEntries.length === 0) return null;
                  const isToday = d === todayIdx;
                  return (
                    <div key={name} className={`rounded-2xl border p-3 ${isToday ? 'bg-cyan-500/5 border-cyan-500/40' : 'bg-slate-900/60 border-slate-800'}`}>
                      <div className="text-[10px] font-mono font-bold uppercase text-slate-400 mb-2">
                        {name} {isToday && <span className="text-cyan-300">· Today</span>}
                      </div>
                      <div className="space-y-2">{dayEntries.map((e) => renderEntry(e, false))}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Planner tab */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Study blocks */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">Study-time planner</h3>
                  <button onClick={() => setShowBlockForm(!showBlockForm)} className="text-[10px] text-cyan-400 hover:underline cursor-pointer flex items-center gap-0.5">
                    <Plus className="w-3 h-3" /> Add block
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">Weekly recurring study blocks. Conflicts with your published class times are flagged below.</p>

                {showBlockForm && (
                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                    <input
                      value={blockForm.label}
                      onChange={(e) => setBlockForm({ ...blockForm, label: e.target.value })}
                      placeholder="e.g. Algorithms revision"
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={blockForm.dayOfWeek}
                        onChange={(e) => setBlockForm({ ...blockForm, dayOfWeek: Number(e.target.value) })}
                        className="px-2 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200"
                      >
                        {WEEKDAYS.map((d, i) => (
                          <option key={d} value={i}>{d}</option>
                        ))}
                      </select>
                      <input type="time" value={blockForm.startTime} onChange={(e) => setBlockForm({ ...blockForm, startTime: e.target.value })} className="px-2 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200" />
                      <input type="time" value={blockForm.endTime} onChange={(e) => setBlockForm({ ...blockForm, endTime: e.target.value })} className="px-2 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200" />
                    </div>
                    <button onClick={addBlock} className="w-full py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold cursor-pointer">Save block</button>
                  </div>
                )}

                {studyBlocks.length === 0 ? (
                  <p className="text-[11px] text-slate-500">No study blocks yet.</p>
                ) : (
                  <div className="space-y-2">
                    {studyBlocks.map((b) => {
                      const conflict = studyConflicts.some((c) => c.block.id === b.id);
                      return (
                        <div key={b.id} className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${conflict ? 'bg-amber-500/10 border-amber-500/30' : 'bg-slate-950/60 border-slate-800'}`}>
                          <div>
                            <div className="text-[11px] font-semibold text-slate-200">{b.label}</div>
                            <div className="text-[10px] text-slate-500">
                              {WEEKDAYS[b.dayOfWeek]} · {routineService.formatMinutes(b.startMin, is24Hour)} – {routineService.formatMinutes(b.endMin, is24Hour)}
                            </div>
                            {conflict && (
                              <div className="text-[9px] text-amber-400 mt-0.5">⚠ overlaps a class</div>
                            )}
                          </div>
                          <button onClick={() => removeBlock(b.id)} className="p-1 text-slate-600 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Exams */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">Exam schedule</h3>
                  <button onClick={() => setShowExamForm(!showExamForm)} className="text-[10px] text-cyan-400 hover:underline cursor-pointer flex items-center gap-0.5">
                    <Plus className="w-3 h-3" /> Add exam
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">Personal exam tracker — DIU does not publish a public exam timetable in this dataset, so nothing is invented here.</p>

                {showExamForm && (
                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                    <input value={examForm.title} onChange={(e) => setExamForm({ ...examForm, title: e.target.value })} placeholder="Exam title *" className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60" />
                    <div className="grid grid-cols-2 gap-2">
                      <input value={examForm.courseCode} onChange={(e) => setExamForm({ ...examForm, courseCode: e.target.value })} placeholder="Course code" className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60" />
                      <input value={examForm.courseName} onChange={(e) => setExamForm({ ...examForm, courseName: e.target.value })} placeholder="Course name" className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60" />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input type="date" value={examForm.date} onChange={(e) => setExamForm({ ...examForm, date: e.target.value })} className="px-2 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200" />
                      <input type="time" value={examForm.startTime} onChange={(e) => setExamForm({ ...examForm, startTime: e.target.value })} className="px-2 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200" />
                      <input value={examForm.room} onChange={(e) => setExamForm({ ...examForm, room: e.target.value })} placeholder="Room" className="px-2 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200" />
                    </div>
                    <button onClick={addExam} className="w-full py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold cursor-pointer">Save exam</button>
                  </div>
                )}

                {personalExams.length === 0 ? (
                  <p className="text-[11px] text-slate-500">No exams scheduled.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {[...personalExams].sort((a, b) => a.date.localeCompare(b.date)).map((ex) => (
                      <div key={ex.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-slate-200 truncate">{ex.title}</div>
                          <div className="text-[10px] text-slate-500">
                            {new Date(ex.date + 'T00:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                            {ex.courseCode ? ` · ${ex.courseCode}` : ''}
                            {ex.startTime ? ` · ${ex.startTime}` : ''}
                            {ex.room ? ` · ${ex.room}` : ''}
                          </div>
                        </div>
                        <button onClick={() => removeExam(ex.id)} className="p-1 text-slate-600 hover:text-red-400 cursor-pointer shrink-0"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {!selection && !loadingMeta && (
        <div className="p-8 rounded-2xl bg-slate-900/50 border border-dashed border-slate-700 text-center">
          <CalendarDays className="w-8 h-8 mx-auto text-slate-600 mb-2" />
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Select your department, batch and section above to load your official DIU class routine.
            Currently published data covers <span className="text-slate-200 font-semibold">CSE, SWE, THM, BRE and NFE</span> departments — other departments show "no routine published" rather than guessed schedules.
          </p>
        </div>
      )}

      {/* Refresh hint */}
      {selection && (
        <div className="flex items-center justify-between text-[10px] font-mono text-slate-600">
          <span>Times shown in your device timezone.</span>
          <button
            onClick={() => window.location.reload()}
            className="flex items-center gap-1 hover:text-slate-400 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Reload data
          </button>
        </div>
      )}
    </div>
  );
};
