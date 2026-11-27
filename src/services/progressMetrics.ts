import type { ExamAttempt, StudySession } from '../types';
import type { IntentionalStudySession } from './learningIntelligence';

export const STUDY_STREAK_THRESHOLD_MINUTES = 10;

export interface ProgressMetrics {
  totalStudyMinutes: number;
  loggedStudySessions: number;
  currentStreak: number;
  longestStreak: number;
  todayStudyMinutes: number;
  todayQualified: boolean;
  dailyStudyMinutes: Array<{ date: string; label: string; minutes: number; isToday: boolean }>;
  completedQuizzes: number;
  bestQuizPercent: number | null;
  averageQuizPercent: number | null;
  recentQuizAveragePercent: number | null;
}

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function shiftDay(key: string, amount: number): string {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return date.toISOString().slice(0, 10);
}

export function calculateProgressMetrics(input: {
  sessions: StudySession[];
  intentionalSessions: IntentionalStudySession[];
  exams: ExamAttempt[];
  timeZone?: string;
  now?: Date;
}): ProgressMetrics {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const durationById = new Map<string, { timestamp: string; minutes: number }>();
  for (const session of input.sessions) {
    const minutes = Number(session.durationMinutes);
    if (session.id && Number.isFinite(minutes) && minutes > 0 && Number.isFinite(Date.parse(session.timestamp))) {
      durationById.set(session.id, { timestamp: session.timestamp, minutes });
    }
  }
  for (const session of input.intentionalSessions) {
    if (session.status !== 'completed' || !session.id) continue;
    const minutes = Number(session.activeSeconds) / 60;
    if (!Number.isFinite(minutes) || minutes <= 0 || !Number.isFinite(Date.parse(session.startedAt))) continue;
    const previous = durationById.get(session.id);
    durationById.set(session.id, { timestamp: session.startedAt, minutes: Math.max(minutes, previous?.minutes ?? 0) });
  }

  const daily = new Map<string, number>();
  for (const session of durationById.values()) {
    const key = dayKey(new Date(session.timestamp), timeZone);
    daily.set(key, (daily.get(key) ?? 0) + session.minutes);
  }
  const today = dayKey(now, timeZone);
  const threshold = STUDY_STREAK_THRESHOLD_MINUTES;
  const qualified = new Set([...daily].filter(([, minutes]) => minutes >= threshold).map(([date]) => date));
  let currentStreak = 0;
  let cursor = qualified.has(today) ? today : shiftDay(today, -1);
  while (qualified.has(cursor)) { currentStreak++; cursor = shiftDay(cursor, -1); }
  let longestStreak = 0;
  for (const date of qualified) {
    let length = 1;
    while (qualified.has(shiftDay(date, -length))) length++;
    longestStreak = Math.max(longestStreak, length);
  }

  const week = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDay(today, index - 6);
    const parsed = new Date(`${date}T12:00:00Z`);
    return { date, label: new Intl.DateTimeFormat(undefined, { timeZone, weekday: 'short' }).format(parsed), minutes: Math.round(daily.get(date) ?? 0), isToday: date === today };
  });
  const quizById = new Map<string, ExamAttempt>();
  for (const exam of input.exams) {
    if (!exam?.id || !Number.isFinite(Number(exam.percentage)) || Number(exam.percentage) < 0 || Number(exam.percentage) > 100 || !Number.isFinite(Date.parse(exam.completedAt))) continue;
    const existing = quizById.get(exam.id);
    if (!existing || Date.parse(exam.completedAt) > Date.parse(existing.completedAt)) quizById.set(exam.id, exam);
  }
  const quizzes = [...quizById.values()]
    .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  const scores = quizzes.map((exam) => Number(exam.percentage));
  return {
    totalStudyMinutes: Math.round([...durationById.values()].reduce((sum, session) => sum + session.minutes, 0)),
    loggedStudySessions: durationById.size,
    currentStreak,
    longestStreak,
    todayStudyMinutes: Math.round(daily.get(today) ?? 0),
    todayQualified: (daily.get(today) ?? 0) >= threshold,
    dailyStudyMinutes: week,
    completedQuizzes: scores.length,
    bestQuizPercent: scores.length ? Math.max(...scores) : null,
    averageQuizPercent: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
    recentQuizAveragePercent: scores.length ? scores.slice(-5).reduce((sum, score) => sum + score, 0) / Math.min(5, scores.length) : null
  };
}
