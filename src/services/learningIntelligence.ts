import { StudySession } from '../types';
import { supabase } from './supabase';
import { updateBkt, recommendNext, rankLearningMemories, normalizeNaliModule, validateLearningEvent, ConceptState, ConceptLink, NaliEvent, NaliRecommendation } from './nali';
import { storageService } from './storage';

export type LearningEventType =
  | 'topic_started' | 'topic_completed' | 'topic_self_reported' | 'course_self_reported_complete' | 'document_opened' | 'document_studied'
  | 'question_attempted' | 'question_answered' | 'question_correct' | 'question_incorrect' | 'paper_solved'
  | 'flashcard_reviewed' | 'flashcard_deck_generated' | 'note_generated' | 'ai_tutor_interaction' | 'quiz_completed' | 'study_session_started'
  | 'study_session_paused' | 'study_session_resumed' | 'study_session_completed' | 'module_visit' | 'answer_feedback'
  | 'coding_attempt' | 'coding_test_result' | 'viva_assessment_completed';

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
  idempotencyKey?: string;
  eventVersion?: number;
  source?: string;
  difficulty?: number;
  result?: boolean;
  confidence?: number;
}

export interface PersistentStudentMemory {
  id: string;
  memory_type: 'episodic' | 'semantic' | 'procedural' | 'temporal';
  content: string;
  confidence: number;
  created_at: string;
  updated_at: string;
  course_id?: string | null;
  topic_id?: string | null;
  importance?: number;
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
  correctCount?: number;
  incorrectCount?: number;
  evidenceReferences?: string[];
  mappingCorrection?: string;
}

export interface DigitalTwinConcept extends TopicMasteryState {
  state: 'unseen' | 'weak-evidence' | 'demonstrated';
  confidenceLabel: 'low' | 'medium' | 'high';
  nextReviewAt?: string;
  explanation: string;
  recentResults: Array<{ at: string; correct: boolean; module: string; evidenceId?: string }>;
  forgotten: boolean;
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
  sourceDeviceId?: string;
  timeZone?: string;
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
const TOPIC_MAPPING_KEY = 'nexora_topic_mapping_corrections';
const ENGAGEMENT_KEY = 'nexora_website_engagement';
const STUDY_RECORDS_KEY = 'nexora_intentional_study_sessions';
const EVENT_OUTBOX_PREFIX = 'nexora_learning_event_outbox:';
const MASTERY_MIN_EVIDENCE = 5;
function scopedKey(key: string): string {
  try { const id = storageService.getProfile().id; return `${key}:${id || 'guest'}`; }
  catch { return `${key}:guest`; }
}

const safeRead = <T,>(key: string, fallback: T): T => {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch { return fallback; }
};
const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

export function stableLearningEventId(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ (code + index), 0x85ebca6b);
  }
  return `evt_${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

function getSourceDeviceId(): string {
  try {
    const key = 'nexora_progress_device_id';
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const value = `device_${crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
    localStorage.setItem(key, value);
    return value;
  } catch { return 'browser-session'; }
}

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

function eventOutboxKey(studentId: string): string { return `${EVENT_OUTBOX_PREFIX}${studentId}`; }

function readEventOutbox(studentId: string): LearningEvent[] {
  return safeRead<LearningEvent[]>(eventOutboxKey(studentId), []);
}

function queueEventForSync(event: LearningEvent): void {
  if (!event.studentId || event.studentId === 'guest') return;
  const queue = readEventOutbox(event.studentId);
  if (queue.some((item) => item.id === event.id)) return;
  queue.push(event);
  try { localStorage.setItem(eventOutboxKey(event.studentId), JSON.stringify(queue.slice(-5000))); }
  catch (error) { console.warn('[NEXORA] Learning event is local-only; cloud retry queue could not be saved.'); }
}

type FlushResult = { sent: number; pending: number };
let learningFlush: Promise<FlushResult> | undefined;

/** Coalesce background writes while retaining the durable outbox for retries. */
export function flushPendingLearningEvents(): Promise<FlushResult> {
  if (learningFlush) return learningFlush;
  learningFlush = flushLearningBatch().catch(() => ({ sent: 0, pending: 1 })).finally(() => {
    learningFlush = undefined;
  });
  void learningFlush.then(result => {
    if (result.sent > 0 && result.pending > 0) setTimeout(() => { void flushPendingLearningEvents(); }, 0);
  });
  return learningFlush;
}

async function flushLearningBatch(): Promise<FlushResult> {
  if (!supabase || typeof localStorage === 'undefined') return { sent: 0, pending: 0 };
  const ownerId = await currentSignedInOwner();
  if (!ownerId) return { sent: 0, pending: 0 };
  const key = eventOutboxKey(ownerId);
  const pending = readEventOutbox(ownerId).slice(0, 100);
  if (!pending.length) return { sent: 0, pending: 0 };
  const rows = pending.map((event) => {
    const metadataDifficulty = event.metadata?.difficulty;
    const difficulty = Number.isFinite(event.difficulty) ? clamp01(event.difficulty!)
      : typeof metadataDifficulty === 'number' && Number.isFinite(metadataDifficulty) ? clamp01(metadataDifficulty) : undefined;
    const rawDuration = event.metadata?.durationSeconds ?? event.metadata?.activeSeconds;
    const durationSeconds = typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= 86400 ? rawDuration : undefined;
    const rawScore = event.metadata?.score;
    const score = typeof rawScore === 'number' && Number.isFinite(rawScore) && rawScore >= 0 ? rawScore : undefined;
    const correct = typeof event.result === 'boolean' ? event.result : typeof event.metadata?.correct === 'boolean' ? event.metadata.correct : undefined;
    const contractEvent: NaliEvent = validateLearningEvent({
      id: event.id,
      userId: ownerId,
      eventType: event.eventType,
      module: normalizeNaliModule(event.module),
      source: event.source || event.module,
      occurredAt: event.timestamp,
      schemaVersion: 1,
      courseId: event.courseId == null ? undefined : String(event.courseId),
      topicId: event.topicId || undefined,
      idempotencyKey: event.idempotencyKey,
      outcome: { correct, score, difficulty, durationSeconds },
      evidence: event.metadata || {},
      evidenceKind: correct == null ? 'interaction' : 'verified_result'
    }, ownerId);
    const evidence = { ...contractEvent.evidence, evidenceKind: contractEvent.evidenceKind, ...(durationSeconds == null ? {} : { durationSeconds }) };
    return {
    id: contractEvent.id,
    user_id: ownerId,
    event_type: contractEvent.eventType,
    occurred_at: contractEvent.occurredAt,
    course_id: contractEvent.courseId || null,
    topic_id: contractEvent.topicId || null,
    module: contractEvent.module,
    related_resource_id: event.relatedResourceId || null,
    metadata: evidence,
    event_version: contractEvent.schemaVersion,
    source: contractEvent.source || contractEvent.module,
    difficulty: contractEvent.outcome?.difficulty ?? null,
    result: contractEvent.outcome?.correct ?? null,
    confidence: Number.isFinite(event.confidence) ? clamp01(event.confidence!) : null,
    idempotency_key: contractEvent.idempotencyKey || null
    };
  });
  // Raw learning events are append-only. Duplicate retries are successful no-ops.
  let { error } = await supabase.from('learning_events').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
  // Older staging schemas remain usable while the additive event migration is pending.
  if (error && ['PGRST204', '42703'].includes(String(error.code))) {
    const legacyRows = rows.map(({ event_version: _version, source: _source, difficulty: _difficulty, result: _result, confidence: _confidence, idempotency_key: _key, ...row }) => row);
    ({ error } = await supabase.from('learning_events').upsert(legacyRows, { onConflict: 'id', ignoreDuplicates: true }));
  }
  if (error) {
    console.warn('[NEXORA] Learning event cloud sync deferred:', error.code || 'network_error');
    return { sent: 0, pending: readEventOutbox(ownerId).length };
  }
  const sentIds = new Set(pending.map((event) => event.id));
  const remaining = readEventOutbox(ownerId).filter((event) => !sentIds.has(event.id));
  if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining));
  else localStorage.removeItem(key);
  return { sent: pending.length, pending: remaining.length };
}

async function syncStudyRecord(session: IntentionalStudySession): Promise<void> {
  const ownerId = await currentOwner(session.studentId);
  if (!ownerId || !supabase) return;
  const { error } = await supabase.from('student_learning_sessions').upsert({
    id: session.id, user_id: ownerId, course_id: session.courseId ? String(session.courseId) : null,
    topic_id: session.topicId || null, activity_type: session.activityType,
    status: session.status, started_at: session.startedAt, ended_at: session.endedAt || null,
    active_seconds: session.activeSeconds, pause_duration_seconds: session.pauseDurationSeconds,
    source_device_id: session.sourceDeviceId || getSourceDeviceId(), time_zone: session.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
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

export function buildDigitalTwin(input: { mastery: TopicMasteryState[]; events: LearningEvent[]; now?: number }): DigitalTwinConcept[] {
  const now = input.now ?? Date.now();
  const reviews = input.events.filter((event) => ['question_correct', 'question_incorrect', 'flashcard_reviewed', 'coding_test_result', 'coding_attempt'].includes(event.eventType));
  return input.mastery.map((state) => {
    const related = reviews.filter((event) => event.topicId === state.topicId || event.relatedResourceId && state.attemptedQuestionIds.includes(event.relatedResourceId))
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const recent = related.slice(-5).flatMap((event) => {
      const correct = typeof event.result === 'boolean' ? event.result : typeof event.metadata?.correct === 'boolean' ? event.metadata.correct : null;
      return correct == null ? [] : [{ at: event.timestamp, correct, module: event.module, evidenceId: event.relatedResourceId }];
    });
    const count = state.evidenceCount;
    const stateLabel: DigitalTwinConcept['state'] = count === 0 ? 'unseen' : count < MASTERY_MIN_EVIDENCE ? 'weak-evidence' : 'demonstrated';
    const lastAt = Date.parse(state.lastEvidenceAt || '');
    const ageDays = Number.isFinite(lastAt) ? Math.max(0, (now - lastAt) / 86_400_000) : Infinity;
    const forgotten = ageDays >= 30 && state.probability < 0.8;
    const intervalDays = Math.max(1, Math.min(60, Math.round(1 + state.probability * 30 * Math.max(0.35, state.confidence))));
    const nextReviewAt = state.lastEvidenceAt && Number.isFinite(lastAt) ? new Date(lastAt + intervalDays * 86_400_000).toISOString() : undefined;
    const explanation = count === 0 ? 'No verified assessment evidence yet; reading or asking questions alone does not change mastery.'
      : count < MASTERY_MIN_EVIDENCE ? `${count} observation${count === 1 ? '' : 's'} so far. This estimate has weak evidence; more independent practice is needed.`
      : `${state.correctCount ?? 0} correct and ${state.incorrectCount ?? 0} incorrect observations inform this estimate.${forgotten ? ' Evidence is stale, so reassess before relying on the estimate.' : ''}`;
    return { ...state, correctCount: state.correctCount ?? 0, incorrectCount: state.incorrectCount ?? 0,
      evidenceReferences: state.attemptedQuestionIds, state: stateLabel,
      confidenceLabel: state.confidence >= 0.75 ? 'high' : state.confidence >= 0.4 ? 'medium' : 'low',
      nextReviewAt, explanation, recentResults: recent, forgotten };
  });
}

export const learningIntelligence = {
  getEvents(): LearningEvent[] { return safeRead<LearningEvent[]>(scopedKey(EVENTS_KEY), []); },

  getProfileLearningEvents(): LearningEvent[] {
    const mappings = safeRead<Record<string, string>>(scopedKey(TOPIC_MAPPING_KEY), {});
    return this.getEvents().map((event) => event.topicId && mappings[event.topicId]
      ? { ...event, topicId: mappings[event.topicId], metadata: { ...(event.metadata || {}), correctedFromTopicId: event.topicId } }
      : event);
  },

  async deleteModuleLearningEvents(studentId: string, module: string): Promise<boolean> {
    const profileId = storageService.getProfile().id;
    if (profileId !== studentId) throw new Error('The active account does not match this learning history.');
    const events = this.getEvents().filter((event) => !(event.studentId === studentId && normalizeNaliModule(event.module) === normalizeNaliModule(module)));
    localStorage.setItem(scopedKey(EVENTS_KEY), JSON.stringify(events));
    const outboxKey = eventOutboxKey(studentId);
    const outbox = readEventOutbox(studentId).filter((event) => normalizeNaliModule(event.module) !== normalizeNaliModule(module));
    if (outbox.length) localStorage.setItem(outboxKey, JSON.stringify(outbox)); else localStorage.removeItem(outboxKey);
    const ownerId = await currentOwner(studentId);
    if (!ownerId || !supabase) return true;
    const { error } = await supabase.from('learning_events').delete().eq('user_id', ownerId).eq('module', normalizeNaliModule(module));
    if (error) { console.warn('[NEXORA] Cloud learning-event deletion deferred:', error.message); return false; }
    return true;
  },

  recordFocusSessionEvent(input: { studentId: string; eventType: LearningEventType; sessionId: string; module?: string; course?: string; topic?: string; metadata?: Record<string, string | number | boolean | null> }): void {
    const module = input.module || 'pomodoro';
    const event = this.recordEvent({ studentId: input.studentId, eventType: input.eventType, module, relatedResourceId: input.sessionId, courseId: input.course, topicId: input.topic, idempotencyKey: `${module}:${input.sessionId}:${input.eventType}`, metadata: input.metadata });
    queueEventForSync(event);
  },

  async getPersistentLearningSignals(studentId: string): Promise<{ events: LearningEvent[]; mastery: TopicMasteryState[] }> {
    const localEvents = this.getEvents().filter((event) => event.studentId === studentId);
    const localMastery = this.getMastery();
    const ownerId = await currentOwner(studentId);
    if (!ownerId || !supabase) return { events: localEvents, mastery: localMastery };
    let [eventResult, masteryResult] = await Promise.all([
      supabase.from('learning_events').select('id,user_id,event_type,occurred_at,course_id,topic_id,module,related_resource_id,metadata,idempotency_key,event_version,source,difficulty,result,confidence')
        .eq('user_id', ownerId).order('occurred_at', { ascending: false }).limit(300),
      supabase.from('student_topic_mastery_states').select('topic_id,course_id,probability,evidence_count,unique_question_count,confidence,classification,updated_at')
        .eq('user_id', ownerId)
    ]);
    if (eventResult.error && ['PGRST204', '42703'].includes(String(eventResult.error.code))) {
      const legacyEventResult = await supabase.from('learning_events').select('id,user_id,event_type,occurred_at,course_id,topic_id,module,related_resource_id,metadata')
        .eq('user_id', ownerId).order('occurred_at', { ascending: false }).limit(300);
      eventResult = legacyEventResult as typeof eventResult;
    }
    if (masteryResult.error && ['PGRST204', '42703'].includes(String(masteryResult.error.code))) {
      masteryResult = await supabase.from('student_topic_mastery_states').select('topic_id,course_id,probability,evidence_count,unique_question_count,confidence,classification,updated_at')
        .eq('user_id', ownerId);
    }
    const cloudEvents: LearningEvent[] = eventResult.error ? [] : (eventResult.data || []).map((row: any) => ({
      id: row.id, studentId: ownerId, eventType: row.event_type as LearningEventType, timestamp: row.occurred_at,
      courseId: row.course_id || undefined, topicId: row.topic_id || undefined, module: row.module,
      relatedResourceId: row.related_resource_id || undefined, metadata: row.metadata || {}, idempotencyKey: row.idempotency_key || undefined,
      eventVersion: row.event_version || 1, source: row.source || row.module, difficulty: row.difficulty ?? undefined,
      result: row.result ?? undefined, confidence: row.confidence ?? undefined
    }));
    const eventsById = new Map<string, LearningEvent>();
    [...cloudEvents, ...localEvents].forEach((event) => eventsById.set(event.id, event));
    const cloudMastery: TopicMasteryState[] = masteryResult.error ? [] : (masteryResult.data || []).map((row: any) => ({
      topicId: row.topic_id, courseId: row.course_id || undefined, probability: Number(row.probability) || 0,
      evidenceCount: Number(row.evidence_count) || 0, uniqueQuestionCount: Number(row.unique_question_count) || 0,
      attemptedQuestionIds: [], confidence: Number(row.confidence) || 0, classification: row.classification,
      lastEvidenceAt: row.updated_at
    }));
    const masteryByTopic = new Map<string, TopicMasteryState>();
    cloudMastery.forEach((state) => masteryByTopic.set(state.topicId, state));
    localMastery.forEach((state) => {
      const cloud = masteryByTopic.get(state.topicId);
      if (!cloud || Date.parse(state.lastEvidenceAt || '') > Date.parse(cloud.lastEvidenceAt || '')) masteryByTopic.set(state.topicId, state);
    });
    return {
      events: [...eventsById.values()].sort((a,b) => Date.parse(a.timestamp)-Date.parse(b.timestamp)).slice(-500),
      mastery: [...masteryByTopic.values()]
    };
  },

  recordEvent(event: Omit<LearningEvent, 'id' | 'timestamp'> & { timestamp?: string }): LearningEvent {
    const events = this.getEvents();
    if (event.idempotencyKey) {
      const existing = events.find((item) => item.idempotencyKey === event.idempotencyKey);
      if (existing) return existing;
    }
    const normalized: LearningEvent = {
      ...event,
      module: normalizeNaliModule(event.module),
      id: event.idempotencyKey ? stableLearningEventId(`${event.studentId}:${event.idempotencyKey}`) : `evt_${crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`,
      timestamp: event.timestamp || new Date().toISOString(),
      metadata: event.metadata ? Object.fromEntries(Object.entries(event.metadata).slice(0, 30)) : undefined,
      eventVersion: event.eventVersion || 1,
      source: event.source || event.module,
      difficulty: Number.isFinite(event.difficulty) ? clamp01(event.difficulty!) : undefined,
      result: typeof event.result === 'boolean' ? event.result : typeof event.metadata?.correct === 'boolean' ? event.metadata.correct : undefined,
      confidence: Number.isFinite(event.confidence) ? clamp01(event.confidence!) : undefined
    };
    events.push(normalized);
    localStorage.setItem(scopedKey(EVENTS_KEY), JSON.stringify(events.slice(-5000)));
    window.dispatchEvent(new Event('nexora:learning-event'));
    queueEventForSync(normalized);
    void flushPendingLearningEvents();
    if ((event.eventType === 'question_correct' || event.eventType === 'question_incorrect') && event.topicId && event.relatedResourceId) {
      this.updateMastery(event.topicId, event.eventType === 'question_correct', event.courseId, undefined, event.relatedResourceId);
    }
    return normalized;
  },

  getMastery(): TopicMasteryState[] { return safeRead<TopicMasteryState[]>(scopedKey(MASTERY_KEY), []); },

  updateMastery(topicId: string, correct: boolean, courseId?: string | number, parameters = { pInitial: 0.2, pLearn: 0.15, pGuess: 0.2, pSlip: 0.1 }, questionId?: string): TopicMasteryState {
    const valid = Object.values(parameters).every((value) => Number.isFinite(value) && value >= 0 && value <= 1);
    if (!valid || parameters.pGuess + parameters.pSlip >= 1 || parameters.pLearn > 1) throw new Error('Invalid Bayesian Knowledge Tracing parameters.');
    const states = this.getMastery();
    const index = states.findIndex((state) => state.topicId === topicId);
    const previous = index >= 0 ? states[index] : undefined;
    // A repeated answer delivery must not increase evidenceCount or refresh the
    // mastery timestamp. updateBkt is idempotent too, but this compatibility
    // state stores its own counters and needs the same guard.
    if (questionId && previous?.attemptedQuestionIds.includes(questionId)) return previous;
    const previousProbability = previous?.probability ?? parameters.pInitial;
    const attemptedQuestionIds = Array.from(new Set([...(previous?.attemptedQuestionIds || []), ...(questionId ? [questionId] : [])])).slice(-200);
    const uniqueQuestionCount = attemptedQuestionIds.length;
    const ownerId = storageService.getProfile().id || 'guest';
    const bkt = updateBkt(previous ? { userId: ownerId, conceptId: topicId, courseId: previous.courseId ? String(previous.courseId) : undefined,
      mastery: previousProbability, confidence: previous.confidence, evidenceCount: previous.evidenceCount, uniqueEvidenceCount: previous.uniqueQuestionCount,
      correctCount: 0, incorrectCount: 0, lastEvaluatedAt: previous.lastEvidenceAt, parameters: { ...parameters, pForget: 0.01 }, version: 1,
      evidenceIds: previous.attemptedQuestionIds } : undefined,
      { userId: ownerId, conceptId: topicId, courseId: courseId ? String(courseId) : undefined, correct,
        evidenceId: questionId || `attempt-${Date.now()}-${Math.random()}` });
    const probability = bkt.mastery;
    const evidenceCount = (previous?.evidenceCount || 0) + 1;
    const next: TopicMasteryState = {
      topicId, courseId: courseId ?? previous?.courseId, probability,
      evidenceCount, uniqueQuestionCount, attemptedQuestionIds,
      confidence: 1 - Math.exp(-uniqueQuestionCount / 5),
      classification: classify(probability, uniqueQuestionCount), lastEvidenceAt: new Date().toISOString(),
      correctCount: (previous?.correctCount || 0) + (correct ? 1 : 0),
      incorrectCount: (previous?.incorrectCount || 0) + (correct ? 0 : 1),
      evidenceReferences: attemptedQuestionIds, mappingCorrection: previous?.mappingCorrection
    };
    if (index >= 0) states[index] = next; else states.push(next);
    localStorage.setItem(scopedKey(MASTERY_KEY), JSON.stringify(states));
    void currentSignedInOwner().then((signedOwnerId) => {
      if (!signedOwnerId || signedOwnerId !== ownerId || !supabase) return;
      return supabase.from('student_topic_mastery_states').upsert({
        user_id: signedOwnerId, topic_id: topicId, course_id: next.courseId ? String(next.courseId) : null,
        probability: next.probability, evidence_count: next.evidenceCount,
        unique_question_count: next.uniqueQuestionCount, confidence: next.confidence,
        classification: next.classification, updated_at: next.lastEvidenceAt
      });
    }).then((result) => { if (result?.error) console.warn('[NEXORA] Mastery cloud sync deferred:', result.error.message); });
    return next;
  },

  correctMasteryMapping(input: { studentId: string; fromTopicId: string; toTopicId: string; courseId?: string | number }): TopicMasteryState {
    const profileId = storageService.getProfile().id || 'guest';
    if (profileId !== input.studentId) throw new Error('The active account does not match this learning profile.');
    const from = input.fromTopicId.trim().slice(0, 160); const to = input.toTopicId.trim().slice(0, 160);
    if (!from || !to || from === to) throw new Error('Choose a different, non-empty topic mapping.');
    const states = this.getMastery(); const sourceIndex = states.findIndex((state) => state.topicId === from);
    if (sourceIndex < 0) throw new Error('No mastery evidence exists for the selected topic.');
    const source = states[sourceIndex]; const targetIndex = states.findIndex((state) => state.topicId === to && String(state.courseId || '') === String(input.courseId ?? source.courseId ?? ''));
    const target = targetIndex >= 0 ? states[targetIndex] : undefined;
    const mergedIds = Array.from(new Set([...(target?.attemptedQuestionIds || []), ...source.attemptedQuestionIds])).slice(-200);
    const merged: TopicMasteryState = {
      ...source, ...target, topicId: to, courseId: input.courseId ?? source.courseId ?? target?.courseId,
      evidenceCount: (target?.evidenceCount || 0) + source.evidenceCount, uniqueQuestionCount: mergedIds.length,
      attemptedQuestionIds: mergedIds, correctCount: (target?.correctCount || 0) + (source.correctCount || 0),
      incorrectCount: (target?.incorrectCount || 0) + (source.incorrectCount || 0),
      evidenceReferences: mergedIds, mappingCorrection: `${from} → ${to}`,
      lastEvidenceAt: [source.lastEvidenceAt, target?.lastEvidenceAt].filter(Boolean).sort().at(-1)
    };
    const nextStates = states.filter((_, index) => index !== sourceIndex && index !== targetIndex);
    nextStates.push(merged); localStorage.setItem(scopedKey(MASTERY_KEY), JSON.stringify(nextStates));
    const mappings = safeRead<Record<string, string>>(scopedKey(TOPIC_MAPPING_KEY), {});
    Object.entries(mappings).forEach(([source, target]) => { if (target === from) mappings[source] = to; });
    mappings[from] = to;
    localStorage.setItem(scopedKey(TOPIC_MAPPING_KEY), JSON.stringify(mappings));
    window.dispatchEvent(new Event('nexora:learning-event'));
    void currentSignedInOwner().then(async (ownerId) => {
      if (!ownerId || ownerId !== input.studentId || !supabase) return;
      await supabase.from('student_topic_mastery_states').delete().eq('user_id', ownerId).eq('topic_id', from);
      const { error } = await supabase.from('student_topic_mastery_states').upsert({ user_id: ownerId, topic_id: to,
        course_id: merged.courseId ? String(merged.courseId) : null, probability: merged.probability,
        evidence_count: merged.evidenceCount, unique_question_count: merged.uniqueQuestionCount, confidence: merged.confidence,
        classification: classify(merged.probability, merged.uniqueQuestionCount), updated_at: merged.lastEvidenceAt || new Date().toISOString() });
      if (error) console.warn('[NEXORA] Topic mapping correction cloud sync deferred:', error.message);
    });
    return merged;
  },

  getRecommendations(): NaliRecommendation[] {
    const profileId = storageService.getProfile().id || 'guest';
    const states: ConceptState[] = this.getMastery().map(s => ({ userId: profileId, conceptId: s.topicId,
      courseId: s.courseId ? String(s.courseId) : undefined, mastery: s.probability, confidence: s.confidence,
      evidenceCount: s.evidenceCount, uniqueEvidenceCount: s.uniqueQuestionCount, correctCount: 0, incorrectCount: 0,
      lastEvaluatedAt: s.lastEvidenceAt, parameters: { pInitial: .2, pLearn: .15, pForget: .01, pSlip: .1, pGuess: .2 }, version: 1 }));
    return recommendNext(states);
  },

  async saveMemory(input: { studentId: string; memoryType: 'episodic' | 'semantic' | 'procedural' | 'temporal'; content: string; sourceEventId: string; confidence: number; courseId?: string; topicId?: string; importance?: number }): Promise<boolean> {
    const ownerId = await currentOwner(input.studentId);
    if (!ownerId || !supabase || !input.content.trim() || input.content.length > 1200) return false;
    const content = input.content.trim();
    const normalizedContent = content.toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const { data: existing, error: lookupError } = await supabase.from('student_memory').select('id,content,confidence')
      .eq('user_id', ownerId).eq('memory_type', input.memoryType).order('updated_at', { ascending: false }).limit(100);
    if (lookupError) { console.warn('[NEXORA] Memory deduplication lookup deferred:', lookupError.message); return false; }
    const duplicate = (existing || []).find((memory: any) => memory.content.toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === normalizedContent);
    if (duplicate) {
      const { error } = await supabase.from('student_memory').update({ confidence: Math.max(Number(duplicate.confidence) || 0, clamp01(input.confidence)), updated_at: new Date().toISOString() })
        .eq('id', duplicate.id).eq('user_id', ownerId);
      if (error) { console.warn('[NEXORA] Memory consolidation deferred:', error.message); return false; }
      return true;
    }
    const { error } = await supabase.from('student_memory').upsert({ user_id: ownerId, memory_type: input.memoryType,
      content, source_event_id: input.sourceEventId, confidence: clamp01(input.confidence), course_id: input.courseId || null,
      topic_id: input.topicId || null, importance: clamp01(input.importance ?? 0.5), updated_at: new Date().toISOString() }, { onConflict: 'user_id,source_event_id' });
    if (error) { console.warn('[NEXORA] Memory persistence deferred:', error.message); return false; }
    return true;
  },

  async getPersistentMemories(limit = 12): Promise<PersistentStudentMemory[]> {
    const ownerId = await currentSignedInOwner(); if (!ownerId || !supabase) return [];
    const { data, error } = await supabase.from('student_memory').select('id,memory_type,content,confidence,created_at,updated_at,course_id,topic_id,importance').eq('user_id', ownerId).order('updated_at', { ascending: false }).limit(Math.max(1, Math.min(50, limit)));
    if (error) { console.warn('[NEXORA] Memory retrieval deferred:', error.message); return []; } return data || [];
  },

  async getRelevantMemories(query: string, courseId?: string, topicId?: string, limit = 8): Promise<PersistentStudentMemory[]> {
    const memories = await this.getPersistentMemories(50);
    return rankLearningMemories(memories, query, courseId, topicId, limit);
  },

  async updatePersistentMemory(input: { studentId: string; memoryId: string; content: string }): Promise<boolean> {
    const ownerId = await currentOwner(input.studentId);
    const content = input.content.trim();
    if (!ownerId || !supabase || !/^[0-9a-f-]{36}$/i.test(input.memoryId) || !content || content.length > 1200) return false;
    const { error } = await supabase.from('student_memory').update({ content, updated_at: new Date().toISOString() })
      .eq('id', input.memoryId).eq('user_id', ownerId);
    if (error) { console.warn('[NEXORA] Memory update deferred:', error.message); return false; }
    return true;
  },

  async deletePersistentMemory(input: { studentId: string; memoryId: string }): Promise<boolean> {
    const ownerId = await currentOwner(input.studentId);
    if (!ownerId || !supabase || !/^[0-9a-f-]{36}$/i.test(input.memoryId)) return false;
    const { error } = await supabase.from('student_memory').delete().eq('id', input.memoryId).eq('user_id', ownerId);
    if (error) { console.warn('[NEXORA] Memory deletion deferred:', error.message); return false; }
    return true;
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
    // The academicService owns durable QBank progress writes. This compatibility
    // hook intentionally does not issue a second competing upsert.
    void input;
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
      sourceDeviceId: getSourceDeviceId(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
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

if (supabase && typeof window !== 'undefined') {
  const retry = () => { void flushPendingLearningEvents(); };
  window.addEventListener('online', retry);
  window.setInterval(retry, 30_000);
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user.id) window.setTimeout(retry, 0);
  });
  window.setTimeout(retry, 0);
}
