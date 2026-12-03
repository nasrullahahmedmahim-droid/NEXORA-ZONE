import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteFocusGuardianState, focusGuardianStorageKey, readFocusGuardianState, visibleDeltaSeconds } from '../src/services/focusGuardian';

function storage(): Storage { const items = new Map<string,string>(); return { getItem: (key) => items.get(key) || null, setItem: (key,value) => { items.set(key,value); }, removeItem: (key) => { items.delete(key); }, clear: () => items.clear(), key: (index) => [...items.keys()][index] || null, get length() { return items.size; } } as Storage; }

test('camera-free Guardian time is an estimate that excludes hidden and long-suspended gaps', () => {
  assert.equal(visibleDeltaSeconds(1000, 3000, true), 2);
  assert.equal(visibleDeltaSeconds(1000, 30_000, true), 15);
  assert.equal(visibleDeltaSeconds(1000, 20_000, false), 0);
  assert.equal(visibleDeltaSeconds(3000, 1000, true), 0);
});

test('Guardian summary storage is isolated by account and can be cleared by owner', () => {
  const db = storage(); const state = { enabled: true, samples: [{ id: 'session-1', startedAt: 'now', endedAt: 'later', visibleSeconds: 60, interruptionCount: 1 }] };
  db.setItem(focusGuardianStorageKey('owner-a'), JSON.stringify(state));
  assert.equal(readFocusGuardianState(db, 'owner-a').samples.length, 1);
  assert.equal(readFocusGuardianState(db, 'owner-b').samples.length, 0);
  deleteFocusGuardianState(db, 'owner-a');
  assert.equal(readFocusGuardianState(db, 'owner-a').samples.length, 0);
});
