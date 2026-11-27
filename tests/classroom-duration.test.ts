import assert from 'node:assert/strict';
import test from 'node:test';
import { formatClassDuration } from '../src/components/classroom/LiveClassroom';

test('classroom timer formats elapsed hours, minutes, and seconds', () => {
  assert.equal(formatClassDuration(0), '00:00:00');
  assert.equal(formatClassDuration(65), '00:01:05');
  assert.equal(formatClassDuration(3605), '01:00:05');
});

test('classroom timer safely handles invalid and negative elapsed values', () => {
  assert.equal(formatClassDuration(-20), '00:00:00');
  assert.equal(formatClassDuration(Number.NaN), '00:00:00');
});
