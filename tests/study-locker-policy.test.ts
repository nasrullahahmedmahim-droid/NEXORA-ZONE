import test from 'node:test';
import assert from 'node:assert/strict';
import { clampLockerActiveSeconds, isLockerTransitionAllowed, lockerPauseDuration } from '../src/server/studyLockerPolicy';

test('locker transitions allow resume and interruption while terminal outcomes cannot be changed', () => {
  assert.equal(isLockerTransitionAllowed('running', 'paused'), true);
  assert.equal(isLockerTransitionAllowed('running', 'interrupted'), true);
  assert.equal(isLockerTransitionAllowed('interrupted', 'running'), true);
  assert.equal(isLockerTransitionAllowed('paused', 'completed'), true);
  assert.equal(isLockerTransitionAllowed('completed', 'running'), false);
  assert.equal(isLockerTransitionAllowed('running', 'planned'), false);
});

test('locker pause durations and active time are bounded and resilient to clock reversal', () => {
  assert.equal(lockerPauseDuration(12, '2026-12-02T00:00:00.000Z', Date.parse('2026-12-02T00:00:45.000Z')), 57);
  assert.equal(lockerPauseDuration(12, 'invalid', Date.now()), 12);
  assert.equal(lockerPauseDuration(12, '2026-12-03T00:00:00.000Z', Date.parse('2026-12-02T00:00:00.000Z')), 12);
  assert.equal(clampLockerActiveSeconds(-5), 0);
  assert.equal(clampLockerActiveSeconds(99999), 21600);
  assert.equal(clampLockerActiveSeconds(Number.NaN), 0);
});
