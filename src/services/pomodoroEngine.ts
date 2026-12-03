export type PomodoroPresetId = 'deep-focus' | 'quick-focus' | 'revision' | 'exam-prep' | 'problem-solving' | 'custom';
export interface PomodoroPreset { id: PomodoroPresetId; label: string; focusMinutes: number; breakMinutes: number; explanation: string }
export const POMODORO_PRESETS: PomodoroPreset[] = [
  { id: 'deep-focus', label: 'Deep Focus', focusMinutes: 50, breakMinutes: 10, explanation: 'A longer block for sustained work, followed by a full recovery break.' },
  { id: 'quick-focus', label: 'Quick Focus', focusMinutes: 15, breakMinutes: 5, explanation: 'A short start for a small task or a low-energy moment.' },
  { id: 'revision', label: 'Revision', focusMinutes: 30, breakMinutes: 7, explanation: 'A moderate block suited to reviewing and recalling material.' },
  { id: 'exam-prep', label: 'Exam Prep', focusMinutes: 40, breakMinutes: 10, explanation: 'A focused practice block with time to reset between rounds.' },
  { id: 'problem-solving', label: 'Problem Solving', focusMinutes: 35, breakMinutes: 8, explanation: 'A mid-length block for working through problems without a forced break.' },
  { id: 'custom', label: 'Custom', focusMinutes: 25, breakMinutes: 5, explanation: 'Your selected focus and break lengths.' }
];
export interface PomodoroRecord { id: string; ownerId: string; preset: PomodoroPresetId; task: string; course: string; topic: string; focusMinutes: number; breakMinutes: number; startedAt?: number; endsAt?: number; pausedAt?: number; accumulatedPauseMs: number; elapsedBeforeRunMs: number; status: 'idle' | 'running' | 'paused' | 'completed' | 'cancelled'; completedAt?: string; focusFeedback?: 'low' | 'medium' | 'high'; difficultyFeedback?: 'easy' | 'medium' | 'hard'; taskCompleted?: boolean; interruptionCount: number; interruptions: Array<{ at: string; reason: string }> }
export function safeDurationMinutes(value: number, max = 180): number { return Math.max(1, Math.min(max, Math.round(Number.isFinite(value) ? value : 25))); }
export function startPomodoro(record: PomodoroRecord, now: number): PomodoroRecord {
  if (record.status === 'running') return record;
  const duration = safeDurationMinutes(record.focusMinutes) * 60_000;
  const elapsed = record.status === 'paused' ? record.elapsedBeforeRunMs : 0;
  const remaining = Math.max(0, duration - elapsed);
  return { ...record, status: 'running', startedAt: now - elapsed, endsAt: now + remaining, pausedAt: undefined, accumulatedPauseMs: record.accumulatedPauseMs + (record.pausedAt ? Math.max(0, now - record.pausedAt) : 0) };
}
export function pausePomodoro(record: PomodoroRecord, now: number): PomodoroRecord {
  if (record.status !== 'running') return record;
  const duration = safeDurationMinutes(record.focusMinutes) * 60_000;
  const elapsed = Math.max(0, duration - Math.max(0, (record.endsAt ?? now) - now));
  return { ...record, status: 'paused', pausedAt: now, endsAt: undefined, elapsedBeforeRunMs: Math.min(duration, elapsed) };
}
export function remainingPomodoroMs(record: PomodoroRecord, now: number): number {
  const duration = safeDurationMinutes(record.focusMinutes) * 60_000;
  if (record.status === 'running') return Math.max(0, (record.endsAt ?? now) - now);
  if (record.status === 'paused') return Math.max(0, duration - record.elapsedBeforeRunMs);
  return duration;
}
export function recoverPomodoro(record: PomodoroRecord, now: number): PomodoroRecord {
  if (record.status !== 'running' || (record.endsAt ?? Infinity) > now) return record;
  return { ...record, status: 'completed', completedAt: new Date(record.endsAt || now).toISOString(), elapsedBeforeRunMs: safeDurationMinutes(record.focusMinutes) * 60_000 };
}
export function finishPomodoro(record: PomodoroRecord, now: number): PomodoroRecord {
  if (record.status !== 'running' || (record.endsAt ?? Infinity) > now) return record;
  return recoverPomodoro(record, now);
}
export function logPomodoroInterruption(record: PomodoroRecord, at: number, reason: string): PomodoroRecord {
  const cleanReason = reason.trim().slice(0, 160);
  if (record.status !== 'running' || !cleanReason) return record;
  return { ...record, interruptionCount: record.interruptionCount + 1, interruptions: [...record.interruptions, { at: new Date(at).toISOString(), reason: cleanReason }].slice(-30) };
}
export function pomodoroRecommendation(input: { preset: PomodoroPresetId; history: PomodoroRecord[]; energy?: 'low' | 'medium' | 'high'; difficulty?: 'easy' | 'medium' | 'hard' }): { focusMinutes: number; breakMinutes: number; explanation: string } {
  const base = POMODORO_PRESETS.find((item) => item.id === input.preset) || POMODORO_PRESETS[0];
  const completed = input.history.filter((item) => item.status === 'completed' && Number.isFinite(item.focusMinutes));
  if (completed.length < 3) return { focusMinutes: base.focusMinutes, breakMinutes: base.breakMinutes, explanation: `${base.explanation} This is a transparent preset; personal session history is still building.` };
  const recent = completed.slice(-12).map((item) => item.focusMinutes).sort((a, b) => a - b);
  let suggested = recent[Math.floor((recent.length - 1) / 2)];
  if (input.energy === 'low') suggested = Math.min(suggested, 25);
  if (input.difficulty === 'hard') suggested = Math.min(60, suggested + 5);
  const focusMinutes = safeDurationMinutes(suggested, 90);
  const breakMinutes = safeDurationMinutes(Math.round(focusMinutes / 5), 30);
  return { focusMinutes, breakMinutes, explanation: `Based on the median of your last ${recent.length} completed focus blocks${input.energy ? ` and your ${input.energy} energy check-in` : ''}. This recommends a timer only; time spent does not indicate mastery.` };
}
