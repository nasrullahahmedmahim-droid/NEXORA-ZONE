import test from 'node:test';
import assert from 'node:assert/strict';
import { getNaliIntegration, isNaliFeatureEnabled, NALI_FEATURE_FLAGS, NALI_INTEGRATIONS } from '../src/services/naliIntegrations';
import { validateLearningEvent } from '../src/services/nali';

test('existing NEXORA modules remain registered and optional future integrations remain inert', () => {
  for (const id of ['tutor', 'rag', 'flashcards', 'exam', 'coding', 'classroom', 'focus_guardian'] as const) {
    assert.equal(getNaliIntegration(id).status, 'active');
  }
  assert.equal(getNaliIntegration('booknote').status, 'active');
  assert.equal(getNaliIntegration('booknote').emitsLearningEvents, true);
  assert.equal(getNaliIntegration('study_locker').status, 'active');
  assert.equal(isNaliFeatureEnabled('booknote_signals'), true);
  assert.equal(getNaliIntegration('study_locker').emitsLearningEvents, true);
  assert.equal(getNaliIntegration('focus_guardian').emitsLearningEvents, true);
  assert.equal(isNaliFeatureEnabled('study_locker_signals'), true);
  assert.equal(isNaliFeatureEnabled('focus_guardian_signals'), true);
  assert.equal(isNaliFeatureEnabled('academic_navigator_signals'), false);
  assert.equal(isNaliFeatureEnabled('academic_navigator_signals', { academic_navigator_signals: true }), true);
  assert.equal(Object.keys(NALI_FEATURE_FLAGS).length, 7);
  assert.equal(Object.keys(NALI_INTEGRATIONS).length, 18);
});

test('learning event contract validates owner, version, timestamp and bounded evidence', () => {
  const event = validateLearningEvent({
    id: 'evt_1', userId: 'owner', module: 'booknote', source: 'booknote', eventType: 'booknote.chapter_completed',
    occurredAt: '2026-12-02T00:00:00.000Z', evidenceKind: 'verified_result',
    outcome: { correct: true, durationSeconds: 45, difficulty: 0.6 }, evidence: { questionId: 'q1' }
  }, 'owner');
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.module, 'booknote');
  assert.equal(event.evidence?.questionId, 'q1');
  assert.throws(() => validateLearningEvent({ ...event, userId: 'other' }, 'owner'), /owner/);
  assert.throws(() => validateLearningEvent({ ...event, occurredAt: 'not-a-date' }, 'owner'), /timestamp/);
  assert.throws(() => validateLearningEvent({ ...event, schemaVersion: 2 } as never, 'owner'), /schema version/);
  assert.throws(() => validateLearningEvent({ ...event, outcome: { durationSeconds: 90000 } }, 'owner'), /duration/);
  assert.throws(() => validateLearningEvent({ ...event, evidence: { payload: 'x'.repeat(4100) } }, 'owner'), /size limit/);
});
