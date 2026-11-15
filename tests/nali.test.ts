import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendNext, scheduleSm2, updateBkt, validateLearningEvent } from '../src/services/nali';

test('BKT keeps mastery distinct from confidence and ignores duplicate evidence', () => {
  const first = updateBkt(undefined, { userId: 'a', conceptId: 'recursion', correct: true, evidenceId: 'q1', at: '2026-01-01T00:00:00Z' });
  assert.ok(first.mastery > .2 && first.mastery < .7);
  assert.ok(first.confidence < .3);
  const duplicate = updateBkt(first, { userId: 'a', conceptId: 'recursion', correct: true, evidenceId: 'q1', at: '2026-01-02T00:00:00Z' });
  assert.equal(duplicate, first);
  const next = updateBkt(first, { userId: 'a', conceptId: 'recursion', correct: false, evidenceId: 'q2', at: '2026-01-02T00:00:00Z' });
  assert.ok(next.mastery < first.mastery);
  assert.ok(next.confidence > first.confidence);
});

test('recommendations surface weak evidence and explain prerequisite risk', () => {
  const weak = updateBkt(undefined, { userId: 'a', conceptId: 'base-cases', correct: false, evidenceId: 'q1' });
  const advanced = updateBkt(undefined, { userId: 'a', conceptId: 'recursion', correct: true, evidenceId: 'q2' });
  const recommendations = recommendNext([weak, advanced], [{ conceptId: 'recursion', prerequisiteId: 'base-cases' }]);
  assert.ok(recommendations.length > 0);
  assert.ok(recommendations.some(item => item.reason.includes('prerequisite')));
});

test('event validation rejects a different account owner', () => {
  assert.throws(() => validateLearningEvent({ id:'evt', userId:'other', module:'exam', eventType:'answer', occurredAt:new Date().toISOString(), evidenceKind:'verified_result' }, 'owner'), /owner/);
});

test('SM-2 resets failed cards and advances successful intervals', () => {
  const failed = scheduleSm2(2, 3, 2.5, 6);
  assert.equal(failed.repetitions, 0);
  assert.equal(failed.intervalDays, 1);
  const passed = scheduleSm2(4, 2, 2.5, 6);
  assert.equal(passed.repetitions, 3);
  assert.equal(passed.intervalDays, 15);
});
