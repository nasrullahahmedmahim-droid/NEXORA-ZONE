import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyStudyTask, normalizeNaliModule, rankLearningMemories, recommendNext, scheduleSm2, updateBkt, validateLearningEvent } from '../src/services/nali';

test('NALI deterministically classifies academic task types from the user prompt and active sources', () => {
  assert.equal(classifyStudyTask('Explain what is recursion?'), 'concept_explanation');
  assert.equal(classifyStudyTask('Solve this matrix equation'), 'mathematical_reasoning');
  assert.equal(classifyStudyTask('Debug this Python function'), 'programming_explanation');
  assert.equal(classifyStudyTask('Explain page 4'), 'document_question');
  assert.equal(classifyStudyTask('What does this show?', false, true), 'image_question');
  assert.equal(classifyStudyTask('Tell me something academic'), 'general_academic');
});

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

test('module aliases normalize events from every major NEXORA area', () => {
  assert.equal(normalizeNaliModule('ai_tutor'), 'tutor');
  assert.equal(normalizeNaliModule('quiz_battle'), 'exam');
  assert.equal(normalizeNaliModule('coding_lab'), 'coding');
  assert.equal(normalizeNaliModule('live_classroom'), 'classroom');
  assert.equal(normalizeNaliModule('documents'), 'library');
});

test('memory ranking favors the active topic and query while bounding semantic fallback', () => {
  const memories = [
    { memory_type: 'semantic', content: 'Learner understands recursion basics', confidence: .8, topic_id: 'recursion', importance: .7 },
    { memory_type: 'temporal', content: 'Recent geometry practice', confidence: .9, topic_id: 'geometry' },
    { memory_type: 'semantic', content: 'Enjoys visual diagrams', confidence: .9 }
  ];
  assert.equal(rankLearningMemories(memories, 'recursion base cases', undefined, 'recursion')[0], memories[0]);
  const fallback = rankLearningMemories([{ ...memories[2], content: 'Unrelated preference' }], 'unmatched', undefined, undefined);
  assert.equal(fallback.length, 1);
});
