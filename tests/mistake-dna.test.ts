import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt } from '../src/types';
import { buildMistakeAutopsy, classifyMistake } from '../src/services/mistakeDna';

function attempt(id: string, completedAt: string, topic: string, isCorrect = false): ExamAttempt {
  return { id, examTitle: 'Practice', subject: 'Math', topic, totalQuestions: 1, score: isCorrect ? 1 : 0, percentage: isCorrect ? 100 : 0, timeSpentSeconds: 30, weakTopics: isCorrect ? [] : [topic], strongTopics: [], completedAt,
    questions: [{ question: 'Explain why this formula applies', options: ['wrong', 'right'], userAnswerIndex: isCorrect ? 1 : 0, correctOptionIndex: 1, isCorrect, explanation: 'Evidence explanation', topic }] };
}

test('classifies only recorded incorrect answers and preserves source evidence', () => {
  const record = classifyMistake(attempt('a1', '2026-12-01T00:00:00Z', 'Limits'), 0);
  assert.equal(record?.category, 'formula_misuse');
  assert.equal(record?.sourceAttemptId, 'a1');
  assert.match(record?.evidence || '', /a1/);
  assert.equal(classifyMistake(attempt('a2', '2026-12-02T00:00:00Z', 'Limits', true), 0), null);
});

test('one answer is not reported as a recurring pattern', () => {
  const report = buildMistakeAutopsy([attempt('a1', '2026-12-01T00:00:00Z', 'Limits')]);
  assert.equal(report.patterns[0].confidence, 'single occurrence; not a pattern');
});

test('repeated mistakes show each supporting attempt', () => {
  const report = buildMistakeAutopsy([
    attempt('a1', '2026-12-01T00:00:00Z', 'Limits'),
    attempt('a2', '2026-12-02T00:00:00Z', 'Limits'),
    attempt('a3', '2026-12-03T00:00:00Z', 'Limits')
  ]);
  assert.equal(report.patterns[0].confidence, 'repeated evidence');
  assert.deepEqual(report.patterns[0].evidence.map((item) => item.sourceAttemptId), ['a1', 'a2', 'a3']);
});
