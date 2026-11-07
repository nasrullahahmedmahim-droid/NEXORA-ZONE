import React, { useEffect, useState } from 'react';
import { UserProfile, StudySession } from '../../types';
import { Flame, Award, BarChart3, TrendingUp } from 'lucide-react';
import { learningIntelligence } from '../../services/learningIntelligence';

interface ProgressOverviewProps {
  profile: UserProfile;
  sessions: StudySession[];
}

export const ProgressOverview: React.FC<ProgressOverviewProps> = ({ profile, sessions }) => {
  const [engagementSessions, setEngagementSessions] = useState(learningIntelligence.getEngagementSessions());
  useEffect(() => {
    const refresh = () => setEngagementSessions(learningIntelligence.getEngagementSessions());
    window.addEventListener('nexora:engagement-updated', refresh);
    return () => window.removeEventListener('nexora:engagement-updated', refresh);
  }, []);
  // Aggregate study sessions by last 7 days
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const todayIdx = new Date().getDay();

  // Create last 7 days array
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const dayName = days[d.getDay()];
    const dateStr = d.toDateString();

    const minutes = sessions
      .filter((s) => new Date(s.timestamp).toDateString() === dateStr)
      .reduce((acc, s) => acc + s.durationMinutes, 0);

    return {
      day: dayName,
      dateStr,
      minutes,
      isToday: i === 6
    };
  });

  const maxMinutes = Math.max(60, ...last7Days.map((d) => d.minutes));
  const weeklyTotalMinutes = last7Days.reduce((acc, d) => acc + d.minutes, 0);
  const todayKey = new Date().toDateString();
  const todayEngagementSeconds = engagementSessions.filter((session) => new Date(session.startedAt).toDateString() === todayKey).reduce((sum, session) => sum + session.activeSeconds, 0);
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);
  const weeklyEngagementSeconds = engagementSessions.filter((session) => new Date(session.startedAt).getTime() >= weekStart.getTime()).reduce((sum, session) => sum + session.activeSeconds, 0);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthlyEngagementSeconds = engagementSessions.filter((session) => new Date(session.startedAt).getTime() >= monthStart.getTime()).reduce((sum, session) => sum + session.activeSeconds, 0);
  const todayEngagementSessions = engagementSessions.filter((session) => new Date(session.startedAt).toDateString() === todayKey).length;
  const studyDays = new Set(sessions.map((session) => new Date(session.timestamp).toDateString()));
  const today = new Date();
  if (!studyDays.has(today.toDateString())) today.setDate(today.getDate() - 1);
  let streakDays = 0;
  while (studyDays.has(today.toDateString())) {
    streakDays++;
    today.setDate(today.getDate() - 1);
  }

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-2">
        <div>
          <h3 className="font-bold text-slate-100 text-base">Progress & Productivity Analytics</h3>
          <p className="text-xs text-slate-400">Time is counted while NEXORA is visible and you have been active recently; focus timer sessions are counted separately.</p>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono text-slate-400">
          <span>Weekly Study: <strong className="text-cyan-400 tabular-nums">{Math.floor(weeklyTotalMinutes / 60)}h {weeklyTotalMinutes % 60}m</strong></span>
          <span>Engagement Today: <strong className="text-violet-300 tabular-nums">{Math.floor(todayEngagementSeconds / 60)}m</strong></span>
          <span>Engagement Week: <strong className="text-violet-300 tabular-nums">{Math.floor(weeklyEngagementSeconds / 3600)}h {Math.floor(weeklyEngagementSeconds % 3600 / 60)}m</strong></span>
          <span>Engagement Month: <strong className="text-violet-300 tabular-nums">{Math.floor(monthlyEngagementSeconds / 3600)}h {Math.floor(monthlyEngagementSeconds % 3600 / 60)}m</strong></span>
          <span>Sessions Today: <strong className="text-violet-300 tabular-nums">{todayEngagementSessions}</strong></span>
          <span>·</span>
          <span>Streak: <strong className="text-amber-400 tabular-nums">{streakDays} days</strong></span>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
        
        {/* Metric Cards Summary */}
        <div className="lg:col-span-5 grid grid-cols-2 gap-3">
          <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Study Streak</span>
              <Flame className="w-4 h-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {streakDays} <span className="text-xs font-normal text-slate-400">days</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Consistent daily focus</p>
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Best Quiz</span>
              <Award className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {profile.stats.bestQuizScore}%
            </div>
            <p className="text-[11px] text-slate-400 mt-1">{profile.stats.quizzesCompleted} quizzes taken</p>
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Chess Rating</span>
              <BarChart3 className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {profile.stats.chessRating}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">{profile.stats.chessWins} victories recorded</p>
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Typing Speed</span>
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {profile.stats.typingBestWpm} <span className="text-xs font-normal text-slate-400">WPM</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">CS speed passage record</p>
          </div>
        </div>

        {/* 7-Day Visual Activity Bar Chart */}
        <div className="lg:col-span-7 p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl">
          <div className="flex items-center justify-between text-xs mb-3">
            <span className="font-semibold text-slate-300">Active NEXORA Time (Minutes)</span>
            <span className="text-slate-400 font-mono">Past 7 Days</span>
          </div>

          <div className="h-36 flex items-end justify-between gap-2 pt-4 px-2">
            {last7Days.map((d, idx) => {
              const heightPercent = maxMinutes > 0 ? Math.max(8, (d.minutes / maxMinutes) * 100) : 8;
              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-2 group">
                  <span className="text-[10px] font-mono tabular-nums text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity">
                    {d.minutes}m
                  </span>
                  <div className="w-full bg-slate-800/80 rounded-t-lg h-24 flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-lg transition-all duration-300 ${
                        d.isToday
                          ? 'bg-gradient-to-t from-cyan-600 to-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.3)]'
                          : d.minutes > 0
                          ? 'bg-indigo-600/70 hover:bg-indigo-500'
                          : 'bg-slate-800/40'
                      }`}
                      style={{ height: `${heightPercent}%` }}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      d.isToday ? 'text-cyan-400 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {d.day}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </div>
  );
};
