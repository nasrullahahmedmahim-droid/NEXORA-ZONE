import test from 'node:test';
import assert from 'node:assert/strict';
import { finishPomodoro, logPomodoroInterruption, pausePomodoro, pomodoroRecommendation, recoverPomodoro, remainingPomodoroMs, safeDurationMinutes, startPomodoro, type PomodoroRecord } from '../src/services/pomodoroEngine';

const record = (): PomodoroRecord => ({ id: 'session-1', ownerId: 'owner-1', preset: 'revision', task: 'Read chapter', topic: 'Biology', course: 'BIO', focusMinutes: 10, breakMinutes: 5, accumulatedPauseMs: 0, elapsedBeforeRunMs: 0, status: 'idle', interruptionCount: 0, interruptions: [] });

test('timestamp based pomodoro pauses, resumes and derives remaining time independent of ticks', () => {
  const running = startPomodoro(record(), 1_000_000);
  assert.equal(running.endsAt, 1_600_000);
  assert.equal(remainingPomodoroMs(running, 1_120_000), 480_000);
  const paused = pausePomodoro(running, 1_120_000);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.elapsedBeforeRunMs, 120_000);
  assert.equal(remainingPomodoroMs(paused, 9_000_000), 480_000);
  const resumed = startPomodoro(paused, 2_000_000);
  assert.equal(resumed.endsAt, 2_480_000);
  assert.equal(resumed.accumulatedPauseMs, 880_000);
  assert.equal(startPomodoro(resumed, 3_000_000), resumed);
});

test('overdue running sessions recover as completed exactly once and bounds are enforced', () => {
  const running = startPomodoro(record(), 1_000_000);
  const recovered = recoverPomodoro(running, 1_700_000);
  assert.equal(recovered.status, 'completed');
  assert.equal(recovered.completedAt, new Date(1_600_000).toISOString());
  assert.equal(recoverPomodoro(recovered, 2_000_000), recovered);
  assert.equal(finishPomodoro(recovered, 2_000_000), recovered);
  assert.equal(safeDurationMinutes(0), 1);
  assert.equal(safeDurationMinutes(500), 180);
});

test('interruption history is optional, bounded, and measured independently from the timer', () => {
  const running = startPomodoro(record(), 1_000_000);
  const unchanged = logPomodoroInterruption(running, 1_050_000, '  ');
  assert.equal(unchanged, running);
  const logged = logPomodoroInterruption(running, 1_050_000, 'phone call');
  assert.equal(logged.interruptionCount, 1);
  assert.equal(logged.interruptions[0].reason, 'phone call');
  assert.equal(logged.endsAt, running.endsAt);
});

test('recommendations use transparent presets until personal history has enough data', () => {
  const defaultSuggestion = pomodoroRecommendation({ preset: 'deep-focus', history: [] });
  assert.equal(defaultSuggestion.focusMinutes, 50);
  assert.match(defaultSuggestion.explanation, /history is still building/);
  const history = [20, 30, 35].map((focusMinutes, index) => ({ ...record(), id: `s${index}`, focusMinutes, status: 'completed' as const }));
  const personal = pomodoroRecommendation({ preset: 'revision', history, energy: 'low' });
  assert.equal(personal.focusMinutes, 25);
  assert.match(personal.explanation, /median of your last 3/);
  assert.match(personal.explanation, /does not indicate mastery/);
});
