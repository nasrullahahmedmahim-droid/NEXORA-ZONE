import type { DocumentItem } from '../types';
import { apiService } from './api';
import { documentService } from './documents';
import { learningIntelligence } from './learningIntelligence';

export type VivaMode = 'programming' | 'mathematics' | 'theory' | 'research-defense' | 'project-defense';
export interface VivaTurn { id: string; question: string; answer: string; feedback: string; sourceReferences: string[]; at: string }
export interface VivaSession { id: string; ownerId: string; topic: string; mode: VivaMode; difficulty: 'easy'|'medium'|'hard'; sourceDocumentId?: string; sourceName?: string; durationMinutes: number; startedAt: string; status: 'active'|'completed'; turns: VivaTurn[] }
const key = (ownerId: string) => `nexora_viva_v1_${encodeURIComponent(ownerId)}`;
export function readVivaSessions(ownerId: string): VivaSession[] {
  try { const items = JSON.parse(localStorage.getItem(key(ownerId)) || '[]'); return Array.isArray(items) ? items.filter((item) => item?.ownerId === ownerId && typeof item.id === 'string').slice(-30) : []; } catch { return []; }
}
function save(ownerId: string, session: VivaSession) {
  if (session.ownerId !== ownerId) throw new Error('Viva session owner mismatch.');
  const sessions = readVivaSessions(ownerId).filter((item) => item.id !== session.id);
  localStorage.setItem(key(ownerId), JSON.stringify([...sessions, session].slice(-30)));
  window.dispatchEvent(new Event('nexora:viva-updated'));
}
function sourceContext(document?: DocumentItem) {
  if (!document) return { text: '', refs: [] as string[] };
  const pages = (document.pages || []).filter((page) => page.text?.trim()).slice(0, 30);
  const text = pages.map((page) => `[${page.citationLabel || `Page ${page.pageNumber}`} | ${document.name}]\n${page.text.slice(0, 3000)}`).join('\n\n').slice(0, 18000);
  return { text, refs: pages.map((page) => `${document.name} · ${page.citationLabel || `Page ${page.pageNumber}`}`) };
}
export async function askVivaQuestion(input: { ownerId: string; topic: string; mode: VivaMode; difficulty: VivaSession['difficulty']; document?: DocumentItem; previous?: VivaTurn[]; answer?: string }) {
  const source = sourceContext(input.document);
  if (input.document && !source.text) throw new Error('The selected source has no readable text. Choose another document or use typed topic-only practice.');
  const history = (input.previous || []).slice(-6).flatMap((turn) => [{ role: 'model' as const, text: turn.question }, { role: 'user' as const, text: turn.answer }]);
  const prompt = input.answer
    ? `Evaluate this student's oral-exam practice answer. This is formative practice, not an official grade. Topic: ${input.topic}. Mode: ${input.mode}. Difficulty: ${input.difficulty}. Answer: ${input.answer.slice(0, 5000)}. Assess conceptual accuracy, reasoning, completeness, application, and clarity; cite only the supplied references; acknowledge uncertainty and alternative correct phrasing. Then give one adaptive follow-up question. Clearly distinguish feedback from the next question.`
    : `Start an oral practice exam. Ask exactly one open-ended ${input.difficulty} question for ${input.topic} in ${input.mode} mode. Do not reveal the answer. Ground it only in the supplied source if present; if source evidence is insufficient, ask a topic-level conceptual question without claiming it came from the source.`;
  const result = await apiService.askAiTutor({ subject: input.topic, question: prompt, history, mode: 'exam-oriented', sourceContext: source.text || undefined, sourceReferences: source.refs });
  return { text: result.text, sourceReferences: source.refs };
}
export async function createVivaSession(input: { ownerId: string; topic: string; mode: VivaMode; difficulty: VivaSession['difficulty']; durationMinutes: number; document?: DocumentItem }) {
  const session: VivaSession = { id: `viva_${crypto.randomUUID()}`, ownerId: input.ownerId, topic: input.topic.trim().slice(0, 160), mode: input.mode, difficulty: input.difficulty, sourceDocumentId: input.document?.id, sourceName: input.document?.name, durationMinutes: Math.max(5, Math.min(60, input.durationMinutes)), startedAt: new Date().toISOString(), status: 'active', turns: [] };
  save(input.ownerId, session);
  const initial = await askVivaQuestion({ ...input, topic: session.topic, difficulty: session.difficulty });
  const turn: VivaTurn = { id: crypto.randomUUID(), question: initial.text, answer: '', feedback: '', sourceReferences: initial.sourceReferences, at: new Date().toISOString() };
  session.turns = [turn]; save(input.ownerId, session);
  return session;
}
export async function answerVivaTurn(ownerId: string, session: VivaSession, answer: string, document?: DocumentItem) {
  if (session.ownerId !== ownerId || session.status !== 'active') throw new Error('This viva session is unavailable.');
  const current = session.turns.at(-1);
  if (!current || current.answer || !answer.trim()) throw new Error('Enter an answer before continuing.');
  const previous = [...session.turns.slice(0, -1), { ...current, answer: answer.trim().slice(0, 5000) }];
  const result = await askVivaQuestion({ ownerId, topic: session.topic, mode: session.mode, difficulty: session.difficulty, document, previous, answer });
  const split = result.text.split(/\n\s*(?:next question|follow-up question|question)\s*:?\s*/i);
  current.answer = answer.trim().slice(0, 5000);
  current.feedback = split[0].trim();
  session.turns[session.turns.length - 1] = current;
  if (split[1]?.trim()) session.turns.push({ id: crypto.randomUUID(), question: split.slice(1).join('\n').trim(), answer: '', feedback: '', sourceReferences: result.sourceReferences, at: new Date().toISOString() });
  else session.status = 'completed';
  save(ownerId, session);
  learningIntelligence.recordEvent({ studentId: ownerId, eventType: 'viva_assessment_completed', module: 'viva', topicId: session.topic, relatedResourceId: session.id, idempotencyKey: `viva:${session.id}:${session.turns.length}`, metadata: { turns: session.turns.length, formative: true } });
  return { session, feedback: current.feedback };
}
export function getVivaDocument(ownerId: string, id?: string, documents: DocumentItem[] = []) {
  const document = documents.find((item) => item.id === id && item.studentId === ownerId);
  if (!document && id) throw new Error('Selected document is not available in this account.');
  return document;
}
export { documentService };
