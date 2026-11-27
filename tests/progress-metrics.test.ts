import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, StudySession } from '../src/types';
import type { IntentionalStudySession } from '../src/services/learningIntelligence';
import { calculateProgressMetrics } from '../src/services/progressMetrics';

const session = (id: string, timestamp: string, durationMinutes: number): StudySession => ({ id, timestamp, durationMinutes, type: 'stopwatch' });
const intentional = (id: string, startedAt: string, activeSeconds: number): IntentionalStudySession => ({
  id, startedAt, timestamp: startedAt, activeSeconds, durationMinutes: activeSeconds / 60,
  pauseDurationSeconds: 0, status: 'completed', activityType: 'focus', studentId: 'student-1', type: 'stopwatch'
});
const exam = (id: string, percentage: number, completedAt: string): ExamAttempt => ({
  id, examTitle: 'Quiz', subject: 'Math', totalQuestions: 1, score: percentage, percentage,
  timeSpentSeconds: 60, weakTopics: [], strongTopics: [], questions: [], completedAt
});

test('deduplicates a focus session mirrored into legacy storage', () => {
  const metrics = calculateProgressMetrics({
    sessions: [session('same', '2026-11-27T02:00:00.000Z', 12)],
    intentionalSessions: [intentional('same', '2026-11-27T02:00:00.000Z', 720)], exams: [],
    timeZone: 'UTC', now: new Date('2026-11-27T12:00:00.000Z')
  });
  assert.equal(metrics.loggedStudySessions, 1);
  assert.equal(metrics.totalStudyMinutes, 12);
  assert.equal(metrics.todayQualified, true);
});

test('streak needs ten focus minutes and keeps today available before qualification', () => {
  const metrics = calculateProgressMetrics({
    sessions: [session('short', '2026-11-27T03:00:00.000Z', 9), session('yesterday', '2026-11-26T03:00:00.000Z', 10)],
    intentionalSessions: [], exams: [], timeZone: 'UTC', now: new Date('2026-11-27T12:00:00.000Z')
  });
  assert.equal(metrics.currentStreak, 1);
  assert.equal(metrics.longestStreak, 1);
  assert.equal(metrics.todayQualified, false);
});

test('groups streak days by the requested timezone', () => {
  const metrics = calculateProgressMetrics({
    sessions: [session('late', '2026-11-26T23:30:00.000Z', 10)], intentionalSessions: [], exams: [],
    timeZone: 'Asia/Dhaka', now: new Date('2026-11-27T12:00:00.000Z')
  });
  assert.equal(metrics.todayStudyMinutes, 10);
  assert.equal(metrics.todayQualified, true);
});

test('returns null for missing quiz results and derives actual score summaries', () => {
  const empty = calculateProgressMetrics({ sessions: [], intentionalSessions: [], exams: [], now: new Date('2026-11-27T12:00:00.000Z') });
  assert.equal(empty.bestQuizPercent, null);
  assert.equal(empty.averageQuizPercent, null);
  const metrics = calculateProgressMetrics({
    sessions: [], intentionalSessions: [],
    exams: [exam('a', 60, '2026-11-26T12:00:00.000Z'), exam('b', 80, '2026-11-27T12:00:00.000Z'), exam('b', 10, '2026-11-26T11:00:00.000Z')],
    now: new Date('2026-11-27T12:00:00.000Z')
  });
  assert.equal(metrics.completedQuizzes, 2);
  assert.equal(metrics.bestQuizPercent, 80);
  assert.equal(metrics.averageQuizPercent, 70);
  assert.equal(metrics.recentQuizAveragePercent, 70);
});
