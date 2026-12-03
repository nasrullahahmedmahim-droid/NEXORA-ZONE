import test from 'node:test';
import assert from 'node:assert/strict';
import { canFallbackFromStudyJobFailure } from '../src/services/api';

test('transient PostgREST pool timeout falls back to the existing direct AI endpoint', () => {
  assert.equal(canFallbackFromStudyJobFailure({ error: 'Study AI job storage failed (504): {"code":"PGRST003","message":"Timed out acquiring connection from connection pool."}' }), true);
});

test('missing job table keeps its existing synchronous fallback', () => {
  assert.equal(canFallbackFromStudyJobFailure({ code: 'STUDY_JOBS_SCHEMA_MISSING' }), true);
});

test('authorization failures do not fall back and silently bypass the job API', () => {
  assert.equal(canFallbackFromStudyJobFailure({ error: 'Sign in to create a persistent Study AI job.' }), false);
});
