import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { learningIntelligence } from './learningIntelligence';

export type LockerStatus = 'planned' | 'running' | 'paused' | 'interrupted' | 'completed' | 'failed' | 'cancelled';
export interface StudyLockerSession { id: string; user_id: string; activity_type: 'study_locker'; status: LockerStatus; started_at: string; ended_at?: string | null; active_seconds: number; pause_duration_seconds: number; course_id?: string | null; topic_id?: string | null; session_metadata: { goal: string; plannedMinutes: number; difficulty: 'easy'|'medium'|'hard'; materials: string[]; mode: 'standard'|'workspace'|'immersive'; guardian: boolean; pomodoroPreset?: string; commitmentOutcome?: string|null; learningOutcome?: string; reflection?: string; nextAction?: string; evidence?: Record<string,string> } }
async function token(): Promise<string> { if (!supabase) throw new Error('Sign-in is required to create a synced Study Locker commitment.'); const { data } = await supabase.auth.getSession(); if (!data.session?.access_token) throw new Error('Sign in to sync this Study Locker commitment.'); return data.session.access_token; }
async function request(path: string, method = 'GET', body?: unknown) { const auth = await token(); const response = await fetch(`/api/study-ai/study-sessions${path}`, { method, headers: { Authorization: `Bearer ${auth}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || `Study Locker request failed (${response.status}).`); return data; }
export const studyLockerService = {
  async active(): Promise<StudyLockerSession|null> { return (await request('/active')).session; },
  async start(input: { idempotencyKey: string; goal: string; plannedMinutes: number; courseId?: string; topic?: string; difficulty: 'easy'|'medium'|'hard'; materials: string[]; mode: 'standard'|'workspace'|'immersive'; guardian: boolean; pomodoroPreset?: string; timeZone: string }): Promise<StudyLockerSession> {
    const session = (await request('', 'POST', input)).session as StudyLockerSession;
    learningIntelligence.recordFocusSessionEvent({ studentId: session.user_id, eventType: 'study_session_started', sessionId: session.id, module: 'study_locker', course: session.course_id || undefined, topic: session.topic_id || undefined, metadata: { plannedMinutes: input.plannedMinutes } });
    return session;
  },
  async transition(sessionId: string, status: LockerStatus, extra: Record<string, unknown> = {}): Promise<StudyLockerSession> {
    const session = (await request(`/${encodeURIComponent(sessionId)}/transition`, 'PATCH', { status, ...extra })).session as StudyLockerSession;
    const eventType = status === 'completed' ? 'study_session_completed' : status === 'paused' ? 'study_session_paused' : status === 'running' ? 'study_session_resumed' : undefined;
    if (eventType) learningIntelligence.recordFocusSessionEvent({ studentId: session.user_id, eventType, sessionId, module: 'study_locker', course: session.course_id || undefined, topic: session.topic_id || undefined, metadata: { activeSeconds: session.active_seconds } });
    return session;
  }
};

// Keep the SupabaseClient type available to future testing adapters without exposing a service key.
export type LockerClient = SupabaseClient;
