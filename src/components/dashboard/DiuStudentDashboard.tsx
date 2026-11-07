import React, { useState, useEffect, useMemo } from 'react';
import {
  CalendarDays,
  Clock,
  MapPin,
  Bookmark,
  History,
  GraduationCap,
  Bot,
  Sparkles,
  ChevronRight,
  Loader2,
  ArrowRight,
  Timer
} from 'lucide-react';
import { UserProfile, RoutineEntry, RoutineSelection } from '../../types';
import { routineService, WEEKDAYS } from '../../services/routine';
import { qbankService } from '../../services/qbank';
import { QBankBookmark, QBankRecentItem } from '../../types';
import { apiService } from '../../services/api';
import { storageService } from '../../services/storage';

interface DiuStudentDashboardProps {
  profile: UserProfile;
  is24Hour?: boolean;
  onNavigate: (tab: string) => void;
  onOpenQuestion?: (id: number) => void;
}

export const DiuStudentDashboard: React.FC<DiuStudentDashboardProps> = ({
  profile,
  is24Hour = false,
  onNavigate,
  onOpenQuestion
}) => {
  const userId = profile?.id;
  const [now, setNow] = useState(new Date());
  const [selection, setSelection] = useState<RoutineSelection | null>(null);
  const [entries, setEntries] = useState<RoutineEntry[]>([]);
  const [routineLoaded, setRoutineLoaded] = useState(false);

  const [bookmarks, setBookmarks] = useState<QBankBookmark[]>([]);
  const [recents, setRecents] = useState<QBankRecentItem[]>([]);
  const [exams, setExams] = useState<any[]>([]);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  // Load routine + personal data
  useEffect(() => {
    let cancelled = false;
    const sel = routineService.getSelection(userId);
    setSelection(sel);
    setBookmarks(qbankService.getBookmarks(userId));
    setRecents(qbankService.getRecents(userId));
    setExams(routineService.getPersonalExams(userId));

    if (sel) {
      routineService
        .getEntriesForSelection(sel)
        .then(({ entries: e }) => {
          if (!cancelled) setEntries(e);
        })
        .catch(() => {})
        .finally(() => !cancelled && setRoutineLoaded(true));
    } else {
      setRoutineLoaded(true);
    }
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const todayIdx = routineService.todayIndex(now);
  const todayClasses = useMemo(() => routineService.entriesForWeekday(entries, todayIdx), [entries, todayIdx]);
  const currentClass = useMemo(() => routineService.currentClasses(entries, now)[0] || null, [entries, now]);
  const nextClass = useMemo(() => routineService.nextClass(entries, now), [entries, now]);

  const upcomingExams = useMemo(() => {
    const todayStr = now.toISOString().slice(0, 10);
    return exams
      .filter((e: any) => e.date >= todayStr)
      .sort((a: any, b: any) => a.date.localeCompare(b.date))
      .slice(0, 4);
  }, [exams, now]);

  const countdown = (target: Date) => {
    const diff = target.getTime() - now.getTime();
    if (diff <= 0) return 'now';
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const d = Math.floor(diff / 86400000);
    if (d > 0) return `${d}d ${h % 24}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  };

  const requestAiSuggestion = async () => {
    setAiLoading(true);
    setAiSuggestion(null);
    try {
      const courseList = todayClasses.map((c) => `${c.c} ${c.t}`).join('; ') || 'general DIU courses';
      const res = await apiService.askAiTutor({
        subject: `${selection?.deptCode || 'CSE'} — today's classes`,
        question: `Give me a concise daily revision plan for a DIU student. Today's classes: ${courseList}. Suggest 3 focused study tasks with time estimates, prioritizing weakest areas. Keep it under 150 words.`,
        mode: 'exam-oriented'
      });
      setAiSuggestion(res.text);
    } catch {
      setAiSuggestion('AI is unavailable right now — try again in a moment.');
    } finally {
      setAiLoading(false);
    }
  };

  const card = 'p-4 rounded-2xl bg-slate-900/70 border border-slate-800';
  const label = 'text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5';

  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-900/60 backdrop-blur-md p-5 sm:p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400">
            <Sparkles className="w-3.5 h-3.5" />
            <span>DIU Student Dashboard</span>
          </div>
          <h3 className="text-lg font-black text-white mt-1">Your Day at DIU</h3>
        </div>
        <button
          onClick={() => onNavigate('routine')}
          className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
        >
          {selection ? 'Edit routine' : 'Set up routine'} <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {!selection ? (
        <button
          onClick={() => onNavigate('routine')}
          className="w-full p-5 rounded-2xl border border-dashed border-slate-700 hover:border-cyan-500/50 transition-colors text-center cursor-pointer group"
        >
          <CalendarDays className="w-7 h-7 mx-auto text-slate-600 group-hover:text-cyan-400 transition-colors" />
          <p className="text-xs text-slate-400 mt-2">
            Connect your DIU routine to see today's classes, countdowns and personalized recommendations.
          </p>
          <span className="inline-block mt-2 text-[11px] font-bold text-cyan-400">Choose department · batch · section →</span>
        </button>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Today's classes */}
          <div className={card}>
            <div className={label}><CalendarDays className="w-3 h-3" /> Today · {WEEKDAYS[todayIdx]}</div>
            <div className="mt-2.5 space-y-1.5 max-h-40 overflow-y-auto">
              {todayClasses.length === 0 ? (
                <p className="text-[11px] text-slate-500">No classes today.</p>
              ) : (
                todayClasses.slice(0, 6).map((c) => {
                  const isNow = currentClass && currentClass.c === c.c && currentClass.s === c.s;
                  return (
                    <div key={`${c.c}-${c.s}-${c.t}`} className={`text-[11px] rounded-lg px-2 py-1.5 ${isNow ? 'bg-cyan-500/15 text-cyan-200' : 'bg-slate-950/60 text-slate-300'}`}>
                      <span className="font-mono font-bold">{c.c}</span> {c.t}
                      <span className="block text-[9px] text-slate-500">
                        {routineService.formatMinutes(c.s, is24Hour)}{c.r ? ` · R${c.r}` : ''}{isNow ? ' · NOW' : ''}
                      </span>
                    </div>
                  );
                })
              )}
              {todayClasses.length > 6 && (
                <p className="text-[9px] text-slate-600">+{todayClasses.length - 6} more</p>
              )}
            </div>
          </div>

          {/* Next class countdown */}
          <div className={`${card} bg-gradient-to-br from-cyan-500/10 to-indigo-500/10 border-cyan-500/30`}>
            <div className={label}><Timer className="w-3 h-3 text-cyan-400" /> Next class</div>
            {nextClass ? (
              <>
                <div className="mt-2 text-sm font-black text-white leading-tight">
                  {nextClass.entry.c} — {nextClass.entry.t}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  {nextClass.dayOffset === 0 ? 'Today' : nextClass.dayOffset === 1 ? 'Tomorrow' : WEEKDAYS[(todayIdx + nextClass.dayOffset) % 7]}
                  {' · '}{routineService.formatMinutes(nextClass.entry.s, is24Hour)}
                </div>
                <div className="mt-1.5 text-xl font-black font-mono text-cyan-300">{countdown(nextClass.startsAt)}</div>
              </>
            ) : (
              <p className="text-[11px] text-slate-500 mt-2">No upcoming classes in published data.</p>
            )}
          </div>

          {/* Saved questions */}
          <div className={card}>
            <div className={label}><Bookmark className="w-3 h-3 text-amber-400" /> Saved questions ({bookmarks.length})</div>
            <div className="mt-2.5 space-y-1.5">
              {bookmarks.length === 0 ? (
                <p className="text-[11px] text-slate-500">Bookmark papers in the Question Bank.</p>
              ) : (
                bookmarks.slice(0, 3).map((b) => (
                  <button
                    key={b.id}
                    onClick={() => onOpenQuestion ? onOpenQuestion(b.id) : onNavigate('qbank')}
                    className="w-full text-left text-[11px] rounded-lg px-2 py-1.5 bg-slate-950/60 hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <span className="font-semibold text-slate-200">{b.courseName}</span>
                    <span className="block text-[9px] text-slate-500">{b.examTypeName} · {b.semesterName}</span>
                  </button>
                ))
              )}
            </div>
            {bookmarks.length > 0 && (
              <button onClick={() => onNavigate('qbank')} className="mt-2 text-[10px] text-cyan-400 hover:underline cursor-pointer">
                View all →
              </button>
            )}
          </div>

          {/* Recent papers + exams */}
          <div className="space-y-4">
            <div className={card}>
              <div className={label}><History className="w-3 h-3" /> Recent papers ({recents.length})</div>
              <div className="mt-2.5 space-y-1.5">
                {recents.length === 0 ? (
                  <p className="text-[11px] text-slate-500">Papers you open appear here.</p>
                ) : (
                  recents.slice(0, 3).map((r) => (
                    <button
                      key={r.id}
                      onClick={() => onOpenQuestion ? onOpenQuestion(r.id) : onNavigate('qbank')}
                      className="w-full text-left text-[11px] rounded-lg px-2 py-1.5 bg-slate-950/60 hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <span className="font-semibold text-slate-200">{r.courseName}</span>
                      <span className="block text-[9px] text-slate-500">{r.examTypeName} · {r.semesterName}</span>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className={card}>
              <div className={label}><GraduationCap className="w-3 h-3 text-amber-400" /> Upcoming exams</div>
              <div className="mt-2.5 space-y-1.5">
                {upcomingExams.length === 0 ? (
                  <p className="text-[11px] text-slate-500">Add exams in My DIU Routine → Planner.</p>
                ) : (
                  upcomingExams.map((ex: any) => (
                    <div key={ex.id} className="text-[11px] rounded-lg px-2 py-1.5 bg-slate-950/60">
                      <span className="font-semibold text-slate-200">{ex.title}</span>
                      <span className="block text-[9px] text-slate-500">
                        {new Date(ex.date + 'T00:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        {ex.startTime ? ` · ${ex.startTime}` : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI revision suggestions */}
      {selection && (
        <div className="rounded-2xl bg-slate-950/60 border border-slate-800 p-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
              <Bot className="w-4 h-4 text-cyan-400" />
              AI revision suggestions
              <span className="text-[10px] font-mono text-slate-500 font-normal">based on today's classes</span>
            </div>
            <button
              onClick={requestAiSuggestion}
              disabled={aiLoading}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[11px] font-semibold hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
              {aiSuggestion ? 'Regenerate' : 'Suggest my study plan'}
            </button>
          </div>
          {aiSuggestion && (
            <pre className="mt-3 whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-slate-300 max-h-48 overflow-y-auto">
              {aiSuggestion}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
