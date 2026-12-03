import type { ExamAttempt } from '../types';

export const MISTAKE_CATEGORIES = [
  'conceptual_misunderstanding', 'logical_reasoning', 'formula_misuse', 'calculation',
  'incomplete_answer', 'misread_question', 'not_enough_evidence'
] as const;
export type MistakeCategory = typeof MISTAKE_CATEGORIES[number];
export interface MistakeRecord {
  id: string;
  sourceAttemptId: string;
  questionIndex: number;
  question: string;
  submittedAnswer: string;
  expectedAnswer: string;
  topic: string;
  category: MistakeCategory;
  confidence: number;
  evidence: string;
  resolved: boolean;
  correctedCategory?: MistakeCategory;
  createdAt: string;
}

export function classifyMistake(attempt: ExamAttempt, questionIndex: number): MistakeRecord | null {
  const item = attempt.questions[questionIndex];
  if (!item || item.isCorrect || item.userAnswerIndex < 0) return null;
  const question = item.question.slice(0, 1000);
  const submittedAnswer = item.options[item.userAnswerIndex]?.slice(0, 500) || 'Answer unavailable';
  const expectedAnswer = item.options[item.correctOptionIndex]?.slice(0, 500) || 'Expected answer unavailable';
  const normalized = question.toLowerCase();
  const category: MistakeCategory = /calculate|compute|evaluate|arithmetic|numeric|how many/.test(normalized)
    ? 'calculation'
    : /formula|equation|substitute|derive/.test(normalized) ? 'formula_misuse'
      : /why|explain|reason|principle|concept/.test(normalized) ? 'conceptual_misunderstanding'
        : normalized.length < 18 ? 'not_enough_evidence' : 'logical_reasoning';
  return {
    id: `${attempt.id}:${questionIndex}`, sourceAttemptId: attempt.id, questionIndex, question,
    submittedAnswer, expectedAnswer, topic: (item.topic || attempt.topic || attempt.subject).slice(0, 120),
    category, confidence: category === 'not_enough_evidence' ? 0.25 : 0.4,
    evidence: `Incorrect answer recorded in attempt ${attempt.id}; classification is a review suggestion based on the question wording.`,
    resolved: false, createdAt: attempt.completedAt
  };
}

export function buildMistakeAutopsy(attempts: ExamAttempt[]) {
  const records = attempts.flatMap((attempt) => attempt.questions.map((_, index) => classifyMistake(attempt, index)).filter((record): record is MistakeRecord => Boolean(record)));
  const patterns = new Map<string, MistakeRecord[]>();
  records.forEach((record) => patterns.set(record.topic, [...(patterns.get(record.topic) || []), record]));
  return { records, patterns: [...patterns].map(([topic, evidence]) => ({ topic, count: evidence.length, evidence, confidence: evidence.length >= 3 ? 'repeated evidence' : evidence.length === 2 ? 'early pattern' : 'single occurrence; not a pattern' })) };
}

const key = (ownerId: string) => `nexora_mistake_dna_v1_${encodeURIComponent(ownerId)}`;
export function readMistakeCorrections(ownerId: string): Record<string, MistakeCategory> {
  try {
    const value = JSON.parse(localStorage.getItem(key(ownerId)) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
export function saveMistakeCorrection(ownerId: string, mistakeId: string, category: MistakeCategory) {
  const next = { ...readMistakeCorrections(ownerId), [mistakeId]: category };
  localStorage.setItem(key(ownerId), JSON.stringify(next));
  window.dispatchEvent(new Event('nexora:mistake-dna-updated'));
}
