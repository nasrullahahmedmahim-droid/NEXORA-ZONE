import type { ExamAttempt, StudySession } from '../types';
import { supabase } from './supabase';
import { storageService } from './storage';
import { learningIntelligence, stableLearningEventId } from './learningIntelligence';
import { calculateProgressMetrics, type ProgressMetrics } from './progressMetrics';

export interface CloudProgressSnapshot {
  metrics: ProgressMetrics;
  cloudBacked: boolean;
  qbank: {
    uniqueQuestionsAttempted: number;
    correctAnswers: number;
    incorrectAnswers: number;
    completedPapers: number;
  };
  flashcards: {
    totalReviewed: number;
    correctReviews: number;
    reviewDays30: number;
    retentionEstimateAvailable: false;
    due?: number;
    overdue?: number;
  };
}

const EMPTY_QBANK = { uniqueQuestionsAttempted: 0, correctAnswers: 0, incorrectAnswers: 0, completedPapers: 0 };

function getFlashcardDueCounts() {
  const now = Date.now();
  const dueCards = storageService.getFlashcards().filter((card) => card.nextReviewDate && Number.isFinite(Date.parse(card.nextReviewDate)) && Date.parse(card.nextReviewDate) <= now);
  return { due: dueCards.length, overdue: dueCards.filter((card) => Date.parse(card.nextReviewDate!) < now - 24 * 60 * 60_000).length };
}

function validTimestamp(value: string): boolean {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed <= Date.now() + 5 * 60_000;
}

function validQuiz(attempt: ExamAttempt): boolean {
  return Boolean(attempt?.id && attempt.id.length <= 160 && validTimestamp(attempt.completedAt)
    && Number.isFinite(attempt.percentage) && attempt.percentage >= 0 && attempt.percentage <= 100
    && Number.isFinite(attempt.totalQuestions) && attempt.totalQuestions > 0);
}

async function syncLegacyStudySessions(userId: string): Promise<void> {
  if (!supabase) return;
  const intentional = learningIntelligence.getIntentionalStudySessions();
  // The old focus timer mirrors completed intentional sessions with the same ID.
  // Skip every mirrored ID so a stale local copy cannot overwrite a live or paused cloud row.
  const intentionalIds = new Set(intentional.map((session) => session.id));
  const legacyById = new Map<string, StudySession>();
  for (const session of storageService.getStudySessions()) {
    if (!session?.id || intentionalIds.has(session.id) || legacyById.has(session.id)) continue;
    const minutes = Number(session.durationMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60 || !validTimestamp(session.timestamp)) continue;
    legacyById.set(session.id, session);
  }
  const rows = [...legacyById.values()].map((session) => {
    const start = new Date(session.timestamp);
    const seconds = Math.round(Number(session.durationMinutes) * 60);
    return {
      id: session.id,
      user_id: userId,
      course_id: session.courseId || null,
      topic_id: session.courseTitle || null,
      activity_type: 'legacy_focus_timer',
      status: 'completed',
      started_at: start.toISOString(),
      ended_at: new Date(start.getTime() + seconds * 1000).toISOString(),
      active_seconds: seconds,
      pause_duration_seconds: 0,
      source_device_id: null,
      time_zone: null,
      updated_at: new Date().toISOString()
    };
  });
  for (let offset = 0; offset < rows.length; offset += 100) {
    let { error } = await supabase.from('student_learning_sessions')
      .upsert(rows.slice(offset, offset + 100), { onConflict: 'id', ignoreDuplicates: true });
    if (error && ['PGRST204', '42703'].includes(String(error.code))) {
      const legacyRows = rows.slice(offset, offset + 100).map(({ source_device_id: _device, time_zone: _timezone, ...row }) => row);
      ({ error } = await supabase.from('student_learning_sessions').upsert(legacyRows, { onConflict: 'id', ignoreDuplicates: true }));
    }
    if (error) throw error;
  }
}

async function syncLocalQuizAttempts(userId: string): Promise<void> {
  if (!supabase) return;
  const attempts = new Map<string, ExamAttempt>();
  for (const attempt of storageService.getExams()) if (validQuiz(attempt) && !attempts.has(attempt.id)) attempts.set(attempt.id, attempt);
  const rows = [...attempts.values()].map((attempt) => {
    const idempotencyKey = `quiz-completed:${attempt.id}`;
    return {
      id: stableLearningEventId(`${userId}:${idempotencyKey}`),
      user_id: userId,
      event_type: 'quiz_completed',
      occurred_at: new Date(attempt.completedAt).toISOString(),
      course_id: null,
      topic_id: attempt.topic || attempt.subject || null,
      module: 'exam',
      related_resource_id: attempt.id,
      metadata: {
        percentage: attempt.percentage,
        score: attempt.score,
        totalQuestions: attempt.totalQuestions,
        subject: String(attempt.subject || '').slice(0, 120),
        topic: String(attempt.topic || '').slice(0, 120)
      },
      event_version: 1,
      source: 'exam-attempt',
      difficulty: null,
      result: null,
      confidence: null,
      idempotency_key: idempotencyKey
    };
  });
  for (let offset = 0; offset < rows.length; offset += 100) {
    let { error } = await supabase.from('learning_events')
      .upsert(rows.slice(offset, offset + 100), { onConflict: 'id', ignoreDuplicates: true });
    if (error && ['PGRST204', '42703'].includes(String(error.code))) {
      const legacyRows = rows.slice(offset, offset + 100).map(({ event_version: _version, source: _source, difficulty: _difficulty, result: _result, confidence: _confidence, idempotency_key: _key, ...row }) => row);
      ({ error } = await supabase.from('learning_events').upsert(legacyRows, { onConflict: 'id', ignoreDuplicates: true }));
    }
    if (error) throw error;
  }
}

function toSnapshot(data: any, timezone: string): CloudProgressSnapshot {
  const dailyRows: Array<{ date: string; minutes: number; isToday: boolean }> = Array.isArray(data.dailyStudyMinutes) ? data.dailyStudyMinutes : [];
  const dailyStudyMinutes = dailyRows.map((row) => ({
    date: String(row.date),
    label: new Intl.DateTimeFormat(undefined, { timeZone: data.timezone || timezone, weekday: 'short' }).format(new Date(`${row.date}T12:00:00Z`)),
    minutes: Number(row.minutes) || 0,
    isToday: Boolean(row.isToday)
  }));
  const quiz = data.quizzes || {};
  const metrics: ProgressMetrics = {
    totalStudyMinutes: Number(data.totalStudyMinutes) || 0,
    loggedStudySessions: Number(data.loggedStudySessions) || 0,
    currentStreak: Number(data.currentStreak) || 0,
    longestStreak: Number(data.longestStreak) || 0,
    todayStudyMinutes: Number(data.todayStudyMinutes) || 0,
    todayQualified: Number(data.todayStudyMinutes) >= 10,
    dailyStudyMinutes,
    completedQuizzes: Number(quiz.completed) || 0,
    bestQuizPercent: quiz.bestPercent == null ? null : Number(quiz.bestPercent),
    averageQuizPercent: quiz.averagePercent == null ? null : Number(quiz.averagePercent),
    recentQuizAveragePercent: quiz.recentAveragePercent == null ? null : Number(quiz.recentAveragePercent)
  };
  const qbank = data.qbank || {};
  const flashcards = data.flashcards || {};
  return {
    metrics,
    cloudBacked: true,
    qbank: {
      uniqueQuestionsAttempted: Number(qbank.uniqueQuestionsAttempted) || 0,
      correctAnswers: Number(qbank.correctAnswers) || 0,
      incorrectAnswers: Number(qbank.incorrectAnswers) || 0,
      completedPapers: Number(qbank.completedPapers) || 0
    },
    flashcards: {
      totalReviewed: Number(flashcards.totalReviewed) || 0,
      correctReviews: Number(flashcards.correctReviews) || 0,
      reviewDays30: Number(flashcards.reviewDays30) || 0,
      retentionEstimateAvailable: false,
      ...getFlashcardDueCounts()
    }
  };
}

export async function loadCloudProgressSnapshot(userId: string, timezone: string): Promise<CloudProgressSnapshot> {
  if (!supabase || !userId || userId === 'guest') throw new Error('Sign in to load cloud progress metrics.');
  const { data: auth } = await supabase.auth.getSession();
  if (auth.session?.user.id !== userId) throw new Error('The active NEXORA account changed. Sign in again to load progress.');

  await Promise.all([syncLegacyStudySessions(userId), syncLocalQuizAttempts(userId)]);
  const { data, error } = await supabase.rpc('nexora_get_my_progress_metrics', { p_timezone: timezone });
  if (error) throw new Error(error.message || 'Could not load cloud progress metrics.');
  if (!data || typeof data !== 'object') throw new Error('Cloud progress returned an invalid response.');
  return toSnapshot(data, timezone);
}

export function getLocalProgressSnapshot(userId: string, sessions: StudySession[], timezone: string): CloudProgressSnapshot {
  const metrics = calculateProgressMetrics({
    sessions,
    intentionalSessions: learningIntelligence.getIntentionalStudySessions(),
    exams: storageService.getExams(),
    timeZone: timezone
  });
  const reviewEvents = learningIntelligence.getEvents().filter((event) => event.studentId === userId && event.eventType === 'flashcard_reviewed');
  const uniqueReviews = [...new Map(reviewEvents.map((event) => [event.id, event])).values()];
  const reviewDays = new Set(uniqueReviews.filter((event) => Date.now() - Date.parse(event.timestamp) <= 30 * 24 * 60 * 60_000).map((event) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(event.timestamp))));
  const solvedPapers = storageService.getSolvedPapers(userId).filter((record) => record.solved).length;
  const due = getFlashcardDueCounts();
  return {
    metrics,
    cloudBacked: false,
    qbank: { ...EMPTY_QBANK, completedPapers: solvedPapers },
    flashcards: {
      totalReviewed: uniqueReviews.length,
      correctReviews: uniqueReviews.filter((event) => event.result === true || event.metadata?.correct === true).length,
      reviewDays30: reviewDays.size,
      retentionEstimateAvailable: false,
      ...due
    }
  };
}
