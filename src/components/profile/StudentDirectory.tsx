import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Loader2, MessageSquare, Search, Users } from 'lucide-react';
import { DirectoryStudent, messagingService, StudentDirectoryPreferences } from '../../services/messaging';
import { UserProfile } from '../../types';
import { isSupabaseConfigured } from '../../services/supabase';

const PAGE_SIZE = 24;
const DEFAULT_VISIBILITY: StudentDirectoryPreferences = { avatarVisible: true, fullNameVisible: true, registrationIdVisible: true, departmentVisible: true, semesterVisible: true, universityVisible: true };
export const StudentDirectory: React.FC<{
  profile: UserProfile;
  theme: 'dark' | 'light';
  onBack: () => void;
  onMessage: (userId: string) => void;
}> = ({ profile, theme, onBack, onMessage }) => {
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<DirectoryStudent[]>([]);
  const [selected, setSelected] = useState<DirectoryStudent | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [preferences, setPreferences] = useState<StudentDirectoryPreferences>(DEFAULT_VISIBILITY);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const requestVersion = useRef(0);
  const light = theme === 'light';
  const panel = light ? 'border-slate-200 bg-white text-slate-900' : 'border-slate-800 bg-slate-900/90 text-white';
  const input = light ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-500' : 'border-slate-700 bg-slate-950 text-white placeholder:text-slate-500';

  useEffect(() => {
    let active = true;
    messagingService.getMyDirectoryPreferences().then((value) => { if (active) { setPreferences(value); setPreferencesReady(true); } })
      .catch((cause) => { if (active) setPreferencesError(cause instanceof Error ? cause.message : 'Visibility settings are unavailable.'); });
    return () => { active = false; };
  }, [profile.id]);

  useEffect(() => {
    if (!isSupabaseConfigured) { setError('Student directory requires a configured Supabase project.'); setLoading(false); setStudents([]); return; }
    const version = ++requestVersion.current;
    const timer = window.setTimeout(() => {
      setLoading(true); setError('');
      messagingService.searchStudentDirectory(query, 0, PAGE_SIZE).then((items) => {
        if (version !== requestVersion.current) return;
        setStudents(items); setHasMore(items.length === PAGE_SIZE); setLoading(false);
      }).catch((cause) => {
        if (version !== requestVersion.current) return;
        setError(cause instanceof Error ? cause.message : 'Could not search students.'); setStudents([]); setHasMore(false); setLoading(false);
      });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [profile.id, query]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const items = await messagingService.searchStudentDirectory(query, students.length, PAGE_SIZE);
      setStudents((current) => [...current, ...items.filter((item) => !current.some((existing) => existing.userId === item.userId))]);
      setHasMore(items.length === PAGE_SIZE);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load more students.'); }
    finally { setLoadingMore(false); }
  };

  const updatePreference = async (key: keyof StudentDirectoryPreferences, value: boolean) => {
    const next = { ...preferences, [key]: value };
    setPreferencesBusy(true); setPreferencesError('');
    try { await messagingService.setMyDirectoryPreferences(next); setPreferences(next); setPreferencesReady(true); }
    catch (cause) { setPreferencesError(cause instanceof Error ? cause.message : 'Could not save visibility settings.'); }
    finally { setPreferencesBusy(false); }
  };

  const avatar = (student: DirectoryStudent, size = 'h-14 w-14') => <span className={`${size} relative grid shrink-0 place-items-center overflow-hidden rounded-full border ${light ? 'border-slate-200 bg-slate-100 text-cyan-800' : 'border-slate-700 bg-slate-800 text-cyan-200'} text-sm font-bold`}>{(student.displayName || student.email).split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}{student.avatarUrl && <img src={student.avatarUrl} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}</span>;

  return <section className={`animate-in fade-in slide-in-from-bottom-2 duration-300 rounded-2xl border p-4 shadow-sm sm:p-6 ${panel}`}>
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><button onClick={onBack} aria-label="Back to profile" className={`rounded-xl border p-2 transition-colors ${light ? 'border-slate-200 hover:bg-slate-100' : 'border-slate-700 hover:bg-slate-800'}`}><ArrowLeft size={17} /></button><div><h2 className="text-lg font-bold">Other Students</h2><p className={`text-xs ${light ? 'text-slate-500' : 'text-slate-400'}`}>Find a NEXORA student and start a conversation.</p></div></div>
      <span className={`flex items-center gap-1.5 text-[11px] ${light ? 'text-slate-500' : 'text-slate-400'}`}><Users size={14} /> Registered NEXORA students</span>
    </header>
    <section className={`mb-4 rounded-xl border p-3 ${light ? 'border-slate-200 bg-slate-50' : 'border-slate-800 bg-slate-950/60'}`} aria-label="Profile visibility settings">
      <div><h3 className="text-sm font-semibold">Profile visibility</h3><p className={`mt-1 text-[11px] ${light ? 'text-slate-500' : 'text-slate-400'}`}>Gmail is visible to signed-in students. Choose which other information to share.</p></div>
      <div className="mt-3 grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-6">{([
        ['avatarVisible', 'Google photo'], ['fullNameVisible', 'Full name'], ['registrationIdVisible', 'DIU ID / roll'], ['departmentVisible', 'Department'], ['semesterVisible', 'Semester'], ['universityVisible', 'University']
      ] as const).map(([key, label]) => <label key={key} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${light ? 'text-slate-700' : 'text-slate-300'}`}><input type="checkbox" checked={preferences[key]} disabled={!preferencesReady || preferencesBusy} onChange={(event) => void updatePreference(key, event.target.checked)} className="accent-cyan-500" />{label}</label>)}</div>
      {preferencesError && <p role="status" className="mt-2 text-[11px] text-amber-600">{preferencesError}</p>}
    </section>
    <p className={`mb-4 text-xs ${light ? 'text-slate-500' : 'text-slate-400'}`}>Signed-in NEXORA student accounts appear here with their available Google and student profile details.</p>
    <label className="relative mb-5 block"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" /><input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={120} placeholder="Search name, Gmail, ID, department, or semester" className={`w-full rounded-xl border py-3 pl-10 pr-4 text-sm outline-none transition focus:border-cyan-500 ${input}`} /></label>
    {error && <div role="alert" className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600">{error}</div>}
    {loading ? <div className={`flex min-h-44 items-center justify-center gap-2 text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}><Loader2 className="h-4 w-4 animate-spin text-cyan-500" />Loading student directory…</div> : !students.length && !error ? <div className={`flex min-h-44 flex-col items-center justify-center text-center ${light ? 'text-slate-500' : 'text-slate-400'}`}><Users className="mb-3 h-8 w-8 text-cyan-500" /><p className="text-sm font-semibold">{query.trim() ? 'No students match that search.' : 'The directory returned no accounts.'}</p><p className="mt-1 text-xs">If you expect registered NEXORA users here, the directory database still needs to be updated.</p></div> : <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{students.map((student) => <article key={student.userId} className={`group min-w-0 rounded-2xl border p-4 transition duration-200 hover:-translate-y-0.5 hover:border-cyan-500/50 hover:shadow-lg ${light ? 'border-slate-200 bg-slate-50 hover:bg-white' : 'border-slate-800 bg-slate-950/50 hover:bg-slate-950'}`}>
        <button type="button" onClick={() => setSelected(student)} aria-label={`View ${student.displayName} profile`} className="flex w-full min-w-0 items-start gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-500">
          {student.avatarUrl && avatar(student)}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{student.displayName || student.email}</span><span className={`mt-1 block truncate text-[11px] ${light ? 'text-slate-500' : 'text-slate-500'}`}>{student.email}</span><span className={`mt-1 block truncate text-[11px] ${light ? 'text-slate-500' : 'text-slate-500'}`}>{[student.registrationId, student.department, student.semester, student.university].filter(Boolean).join(' · ')}</span></span>
        </button>
        {student.userId === profile.id ? <button type="button" disabled className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-400/30 px-3 py-2 text-xs font-bold opacity-60"><Users size={14} />You</button> : <button type="button" onClick={() => onMessage(student.userId)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500"><MessageSquare size={14} />Message</button>}
      </article>)}</div>
      {hasMore && <div className="mt-5 text-center"><button onClick={() => void loadMore()} disabled={loadingMore} className="rounded-xl border border-cyan-500/40 px-4 py-2 text-xs font-bold text-cyan-600 transition hover:bg-cyan-500/10 disabled:opacity-50">{loadingMore ? 'Loading…' : 'Load more students'}</button></div>}
    </>}
    {selected && <div role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setSelected(null); }} className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/70 p-3 [padding-top:max(.75rem,env(safe-area-inset-top))] [padding-bottom:max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm"><section role="dialog" aria-modal="true" aria-label={`${selected.displayName} student profile`} className={`my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto animate-in zoom-in-95 rounded-2xl border p-4 shadow-2xl duration-200 sm:p-6 ${panel}`}>
      <div className="mb-5 flex items-start justify-between gap-3"><div className="flex items-center gap-3">{selected.avatarUrl && avatar(selected, 'h-16 w-16')}<div className="min-w-0"><h3 className="truncate text-base font-bold">{selected.displayName || selected.email}</h3><p className={`text-xs ${light ? 'text-slate-500' : 'text-slate-400'}`}>NEXORA student</p></div></div><button aria-label="Close student preview" onClick={() => setSelected(null)} className={`rounded-lg p-1 text-lg leading-none ${light ? 'text-slate-500 hover:bg-slate-100' : 'text-slate-400 hover:bg-slate-800'}`}>×</button></div>
      <dl className={`space-y-3 text-xs ${light ? 'text-slate-600' : 'text-slate-400'}`}>
        {selected.email && <div><dt className="font-semibold">Gmail address</dt><dd className="mt-1 break-all">{selected.email}</dd></div>}
        {selected.registrationId && <div><dt className="font-semibold">DIU registration ID</dt><dd className="mt-1">{selected.registrationId}</dd></div>}
        {selected.department && <div><dt className="font-semibold">Department</dt><dd className="mt-1">{selected.department}</dd></div>}
        {selected.semester && <div><dt className="font-semibold">Semester</dt><dd className="mt-1">{selected.semester}</dd></div>}
        {selected.university && <div><dt className="font-semibold">University</dt><dd className="mt-1">{selected.university}</dd></div>}
      </dl>
      {selected.userId !== profile.id && <button onClick={() => onMessage(selected.userId)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"><MessageSquare size={16} />Message</button>}
    </section></div>}
  </section>;
};
