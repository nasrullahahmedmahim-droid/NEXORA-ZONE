import test from 'node:test';
import assert from 'node:assert/strict';
import { buildImprovementCandidates, evaluateImprovementCandidate } from '../src/server/naliQuality';

test('quality candidates use aggregate counters and omit low-volume signals', () => {
  assert.deepEqual(buildImprovementCandidates({ extraction_partial: 4, provider_error: 2, unknown: 99 }), [
    { category: 'DOCUMENT_PARSING', signal: 'extraction_partial', count: 4, status: 'needs_benchmark' }
  ]);
});

test('improvement gate rejects regressions and requires a measured improvement', () => {
  assert.equal(evaluateImprovementCandidate({ baseline: { grounding: .8, latency: .5 }, candidate: { grounding: .9, latency: .45 }, directions: { latency: 'lower' } }).eligible, true);
  assert.equal(evaluateImprovementCandidate({ baseline: { grounding: .8, citations: .9 }, candidate: { grounding: .9, citations: .85 }, directions: { citations: 'higher' } }).eligible, false);
  assert.equal(evaluateImprovementCandidate({ baseline: { grounding: .8 }, candidate: { grounding: .8 } }).eligible, false);
});
