import { StudySession } from '../types';
import { supabase } from './supabase';

export type LearningEventType =
  | 'topic_started' | 'topic_completed' | 'topic_self_reported' | 'course_self_reported_complete' | 'document_opened' | 'document_studied'
  | 'question_attempted' | 'question_answered' | 'question_correct' | 'question_incorrect' | 'paper_solved'
  | 'flashcard_reviewed' | 'flashcard_deck_generated' | 'note_generated' | 'ai_tutor_interaction' | 'study_session_started'
  | 'study_session_paused' | 'study_session_resumed' | 'study_session_completed' | 'module_visit';

export interface LearningEvent {
  id: string;
  studentId: string;
  eventType: LearningEventType;
  timestamp: string;
  courseId?: string | number;
  topicId?: string;
  module: string;
  relatedResourceId?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface TopicMasteryState {
  topicId: string;
  courseId?: string | number;
  probability: number;
  evidenceCount: number;
  uniqueQuestionCount: number;
  attemptedQuestionIds: string[];
  confidence: number;
  classification: 'insufficient-evidence' | 'weak' | 'developing' | 'proficient' | 'strong' | 'mastered';
  lastEvidenceAt?: string;
}

export type IntentionalStudySession = Omit<StudySession, 'courseId'> & {
  studentId: string;
  courseId?: string | number;
  topicId?: string;
  activeSeconds: number;
  pauseDurationSeconds: number;
  status: 'running' | 'paused' | 'completed';
  activityType: string;
  startedAt: string;
  endedAt?: string;
};

export interface RecommendationSignals {
  weakness: number;
  deadlineUrgency: number;
  revisionUrgency: number;
  syllabusImportance: number;
  retentionRisk: number;
}

const EVENTS_KEY = 'nexora_learning_events';
const MASTERY_KEY = 'nexora_topic_mastery';
const ENGAGEMENT_KEY = 'nexora_website_engagement';
const STUDY_RECORDS_KEY = 'nexora_intentional_study_sessions';
const MASTERY_MIN_EVIDENCE = 5;

const safeRead = <T,>(key: string, fallback: T): T => {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch { return fallback; }
};
const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

async function currentOwner(studentId: string): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  const ownerId = data.session?.user.id;
  return ownerId && ownerId === studentId ? ownerId : null;
}

async function currentSignedInOwner(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id || null;
}

async function syncStudyRecord(session: IntentionalStudySession): Promise<void> {
  const ownerId = await currentOwner(session.studentId);
  if (!ownerId || !supabase) return;
  const { error } = await supabase.from('student_learning_sessions').upsert({
    id: session.id, user_id: ownerId, course_id: session.courseId ? String(session.courseId) : null,
    topic_id: session.topicId || null, activity_type: session.activityType,
    status: session.status, started_at: session.startedAt, ended_at: session.endedAt || null,
    active_seconds: session.activeSeconds, pause_duration_seconds: session.pauseDurationSeconds,
    updated_at: new Date().toISOString()
  });
  if (error) console.warn('[NEXORA] Study session cloud sync deferred:', error.message);
}

function classify(probability: number, evidence: number): TopicMasteryState['classification'] {
  if (evidence < MASTERY_MIN_EVIDENCE) return 'insufficient-evidence';
  if (probability < 0.4) return 'weak';
  if (probability < 0.6) return 'developing';
  if (probability < 0.8) return 'proficient';
  if (probability < 0.95) return 'strong';
  return 'mastered';
}

export const learningIntelligence = {
  getEvents(): LearningEvent[] { return safeRead<LearningEvent[]>(EVENTS_KEY, []); },

  recordEvent(event: Omit<LearningEvent, 'id' | 'timestamp'> & { timestamp?: string }): LearningEvent {
    const normalized: LearningEvent = {
      ...event,
      id: `evt_${crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`,
      timestamp: event.timestamp || new Date().toISOString(),
      metadata: event.metadata ? Object.fromEntries(Object.entries(event.metadata).slice(0, 30)) : undefined
    };
    const events = this.getEvents();
    events.push(normalized);
    localStorage.setItem(EVENTS_KEY, JSON.stringify(events.slice(-5000)));
    window.dispatchEvent(new Event('nexora:learning-event'));
    void currentOwner(normalized.studentId).then((ownerId) => {
      if (!ownerId || !supabase) return;
      return supabase.from('learning_events').upsert({
        id: normalized.id, user_id: ownerId, event_type: normalized.eventType,
        occurred_at: normalized.timestamp, course_id: normalized.courseId ? String(normalized.courseId) : null,
        topic_id: normalized.topicId || null, module: normalized.module,
        related_resource_id: normalized.relatedResourceId || null, metadata: normalized.metadata || {}
      });
    }).then((result) => { if (result?.error) console.warn('[NEXORA] Learning event cloud sync deferred:', result.error.message); });
    if ((event.eventType === 'question_correct' || event.eventType === 'question_incorrect') && event.topicId && event.relatedResourceId) {
      this.updateMastery(event.topicId, event.eventType === 'question_correct', event.courseId, undefined, event.relatedResourceId);
    }
    return normalized;
  },

  getMastery(): TopicMasteryState[] { return safeRead<TopicMasteryState[]>(MASTERY_KEY, []); },

  updateMastery(topicId: string, correct: boolean, courseId?: string | number, parameters = { pInitial: 0.2, pLearn: 0.15, pGuess: 0.2, pSlip: 0.1 }, questionId?: string): TopicMasteryState {
    const valid = Object.values(parameters).every((value) => Number.isFinite(value) && value >= 0 && value <= 1);
    if (!valid || parameters.pGuess + parameters.pSlip >= 1 || parameters.pLearn > 1) throw new Error('Invalid Bayesian Knowledge Tracing parameters.');
    const states = this.getMastery();
    const index = states.findIndex((state) => state.topicId === topicId);
    const previous = index >= 0 ? states[index] : undefined;
    const previousProbability = previous?.probability ?? parameters.pInitial;
    const daysSinceEvidence = previous?.lastEvidenceAt ? Math.max(0, (Date.now() - Date.parse(previous.lastEvidenceAt)) / 86_400_000) : 0;
    const prior = parameters.pInitial + (previousProbability - parameters.pInitial) * Math.pow(0.5, daysSinceEvidence / 30);
    const numerator = correct ? prior * (1 - parameters.pSlip) : prior * parameters.pSlip;
    const denominator = correct
      ? numerator + (1 - prior) * parameters.pGuess
      : numerator + (1 - prior) * (1 - parameters.pGuess);
    const posterior = denominator > 0 ? numerator / denominator : prior;
    const learnedProbability = posterior + (1 - posterior) * parameters.pLearn;
    const repeatedQuestion = Boolean(questionId && previous?.attemptedQuestionIds.includes(questionId));
    const probability = prior + (learnedProbability - prior) * (repeatedQuestion ? 0.25 : 1);
    const evidenceCount = (previous?.evidenceCount || 0) + 1;
    const attemptedQuestionIds = Array.from(new Set([...(previous?.attemptedQuestionIds || []), ...(questionId ? [questionId] : [])])).slice(-200);
    const uniqueQuestionCount = attemptedQuestionIds.length;
    const next: TopicMasteryState = {
      topicId, courseId: courseId ?? previous?.courseId, probability,
      evidenceCount, uniqueQuestionCount, attemptedQuestionIds,
      confidence: 1 - Math.exp(-uniqueQuestionCount / 8),
      classification: classify(probability, uniqueQuestionCount), lastEvidenceAt: new Date().toISOString()
    };
    if (index >= 0) states[index] = next; else states.push(next);
    localStorage.setItem(MASTERY_KEY, JSON.stringify(states));
    void currentSignedInOwner().then((ownerId) => {
      if (!ownerId || !supabase) return;
      return supabase.from('student_topic_mastery_states').upsert({
        user_id: ownerId, topic_id: topicId, course_id: next.courseId ? String(next.courseId) : null,
        probability: next.probability, evidence_count: next.evidenceCount,
        unique_question_count: next.uniqueQuestionCount, confidence: next.confidence,
        classification: next.classification, updated_at: next.lastEvidenceAt
      });
    }).then((result) => { if (result?.error) console.warn('[NEXORA] Mastery cloud sync deferred:', result.error.message); });
    return next;
  },

  priorityScore(signals: RecommendationSignals): number {
    const weights: Record<keyof RecommendationSignals, number> = {
      weakness: 0.3, deadlineUrgency: 0.25, revisionUrgency: 0.2, syllabusImportance: 0.15, retentionRisk: 0.1
    };
    return Object.entries(weights).reduce((sum, [key, weight]) => sum + clamp01(signals[key as keyof RecommendationSignals]) * weight, 0);
  },

  getEngagementSessions(): Array<{ id: string; startedAt: string; endedAt?: string; activeSeconds: number; modules: Record<string, number> }> {
    return safeRead(ENGAGEMENT_KEY, []);
  },

  saveEngagementSessions(sessions: ReturnType<typeof this.getEngagementSessions>): void {
    localStorage.setItem(ENGAGEMENT_KEY, JSON.stringify(sessions.slice(-5000)));
    window.dispatchEvent(new Event('nexora:engagement-updated'));
  },

  syncEngagementSession(session: ReturnType<typeof this.getEngagementSessions>[number]): void {
    void currentSignedInOwner().then((ownerId) => {
      if (!ownerId || !supabase) return;
      return supabase.from('student_engagement_sessions').upsert({
        id: session.id, user_id: ownerId, started_at: session.startedAt,
        ended_at: session.endedAt || null, active_seconds: session.activeSeconds,
        module_seconds: session.modules, last_heartbeat_at: new Date().toISOString()
      });
    }).then((result) => { if (result?.error) console.warn('[NEXORA] Engagement cloud sync deferred:', result.error.message); });
  },

  syncQbankProgress(input: { questionPaperId: number; courseId: number; semesterId?: number; examTypeId?: number; solved: boolean; solvedAt?: string }): void {
    void currentSignedInOwner().then((ownerId) => {
      if (!ownerId || !supabase) return;
      return supabase.from('student_qbank_progress').upsert({
        user_id: ownerId, question_paper_id: input.questionPaperId, course_id: input.courseId,
        semester_id: input.semesterId || null, exam_type_id: input.examTypeId || null,
        solved: input.solved, solved_at: input.solved ? input.solvedAt || new Date().toISOString() : null,
        updated_at: new Date().toISOString()
      });
    }).then((result) => { if (result?.error) console.warn('[NEXORA] QBank progress cloud sync deferred:', result.error.message); });
  },

  getIntentionalStudySessions(): IntentionalStudySession[] {
    return safeRead<IntentionalStudySession[]>(STUDY_RECORDS_KEY, []);
  },

  saveIntentionalStudySessions(sessions: IntentionalStudySession[]): void {
    localStorage.setItem(STUDY_RECORDS_KEY, JSON.stringify(sessions.slice(-5000)));
    window.dispatchEvent(new Event('nexora:study-sessions-updated'));
  },

  startStudySession(input: { studentId: string; courseId?: string | number; topicId?: string; topic?: string; activityType: string }) {
    const existing = this.getIntentionalStudySessions();
    if (existing.some((session) => session.studentId === input.studentId && (session.status === 'running' || session.status === 'paused'))) throw new Error('Finish the current study session before starting another.');
    const now = new Date().toISOString();
    const session: IntentionalStudySession = {
      id: `study_${crypto.randomUUID?.() || Date.now()}`,
      studentId: input.studentId,
      courseId: input.courseId,
      topicId: input.topicId,
      courseTitle: input.topic || 'Study session',
      durationMinutes: 0,
      activeSeconds: 0,
      pauseDurationSeconds: 0,
      type: 'stopwatch' as StudySession['type'],
      activityType: input.activityType,
      status: 'running' as const,
      timestamp: now,
      startedAt: now,
      notes: input.topic || undefined
    };
    this.saveIntentionalStudySessions([...existing, session]);
    void syncStudyRecord(session);
    this.recordEvent({ studentId: input.studentId, eventType: 'study_session_started', timestamp: now, courseId: input.courseId, topicId: input.topicId, module: input.activityType, relatedResourceId: session.id });
    return session;
  },

  addStudySeconds(sessionId: string, seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const sessions = this.getIntentionalStudySessions();
    const updated = sessions.map((session) => session.id === sessionId && session.status === 'running'
      ? { ...session, activeSeconds: session.activeSeconds + Math.floor(seconds), durationMinutes: Math.floor((session.activeSeconds + seconds) / 60) }
      : session);
    this.saveIntentionalStudySessions(updated);
    const session = updated.find((item) => item.id === sessionId);
    if (session && session.activeSeconds % 30 < seconds) void syncStudyRecord(session);
  },

  pauseStudySession(sessionId: string): void {
    const sessions = this.getIntentionalStudySessions();
    const updated = sessions.map((session) => session.id === sessionId && session.status === 'running' ? { ...session, status: 'paused' as const } : session);
    this.saveIntentionalStudySessions(updated);
    const session = updated.find((item) => item.id === sessionId);
    if (session) void syncStudyRecord(session);
    if (session) {
      const pauseStartedAt = new Date().toISOString();
      const withPause = { ...session, pauseStartedAt } as IntentionalStudySession & { pauseStartedAt?: string };
      this.saveIntentionalStudySessions(updated.map((item) => item.id === sessionId ? withPause : item));
      void syncStudyRecord(withPause);
      this.recordEvent({ studentId: session.studentId || 'guest', eventType: 'study_session_paused', courseId: session.courseId, topicId: session.topicId, module: session.activityType, relatedResourceId: sessionId });
    }
  },

  resumeStudySession(sessionId: string): void {
    const sessions = this.getIntentionalStudySessions();
    const resumedAt = Date.now();
    const updated = sessions.map((session) => {
      if (session.id !== sessionId || session.status !== 'paused') return session;
      const pauseStart = Date.parse((session as IntentionalStudySession & { pauseStartedAt?: string }).pauseStartedAt || '');
      const pauseDurationSeconds = Number.isFinite(pauseStart) ? session.pauseDurationSeconds + Math.max(0, Math.floor((resumedAt - pauseStart) / 1000)) : session.pauseDurationSeconds;
      const { pauseStartedAt: _pauseStartedAt, ...resumedSession } = session as IntentionalStudySession & { pauseStartedAt?: string };
      return { ...resumedSession, pauseDurationSeconds, status: 'running' as const };
    });
    this.saveIntentionalStudySessions(updated);
    const session = updated.find((item) => item.id === sessionId);
    if (session) void syncStudyRecord(session);
    if (session) this.recordEvent({ studentId: session.studentId || 'guest', eventType: 'study_session_resumed', courseId: session.courseId, topicId: session.topicId, module: session.activityType, relatedResourceId: sessionId });
  },

  finishStudySession(sessionId: string) {
    const sessions = this.getIntentionalStudySessions();
    const now = new Date().toISOString();
    const updated = sessions.map((session) => session.id === sessionId && session.status !== 'completed' ? { ...session, status: 'completed' as const, endedAt: now } : session);
    this.saveIntentionalStudySessions(updated);
    const session = updated.find((item) => item.id === sessionId);
    if (session) void syncStudyRecord(session);
    if (session) this.recordEvent({ studentId: session.studentId || 'guest', eventType: 'study_session_completed', timestamp: now, courseId: session.courseId, topicId: session.topicId, module: session.activityType, relatedResourceId: sessionId, metadata: { activeSeconds: session.activeSeconds } });
    return session;
  }
};
