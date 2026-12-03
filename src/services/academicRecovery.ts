import type { DocumentItem, ExamAttempt, Flashcard } from '../types';
import type { DigitalTwinConcept } from './learningIntelligence';
import { knowledgeGraphService } from './knowledgeGraph';

export type RecoveryActionKind = 'prerequisite'|'reading'|'explanation'|'practice'|'flashcards'|'reassessment';
export interface RecoveryAction { id: string; kind: RecoveryActionKind; title: string; reason: string; evidenceIds: string[]; sourceDocumentId?: string; completed: boolean }
export interface RecoveryPlan { id: string; ownerId: string; topic: string; confidence: number; evidenceIds: string[]; createdAt: string; updatedAt: string; actions: RecoveryAction[]; status: 'active'|'completed' }
const key = (ownerId: string) => `nexora_recovery_v1_${encodeURIComponent(ownerId)}`;
export function readRecoveryPlans(ownerId: string): RecoveryPlan[] {
  try { const list = JSON.parse(localStorage.getItem(key(ownerId)) || '[]'); return Array.isArray(list) ? list.filter((item) => item?.ownerId === ownerId && typeof item.id === 'string').slice(-50) : []; } catch { return []; }
}
export function proposeRecoveryPlan(input: { ownerId: string; concept: DigitalTwinConcept; attempts: ExamAttempt[]; cards: Flashcard[]; documents: DocumentItem[]; prerequisites?: string[] }): RecoveryPlan {
  const topic = input.concept.topicId;
  const relatedAttempts = input.attempts.filter((attempt) => (attempt.topic || attempt.subject) === topic || attempt.weakTopics.includes(topic));
  const evidenceIds = [...new Set([...(input.concept.evidenceReferences || []), ...relatedAttempts.map((attempt) => attempt.id)])].slice(0, 100);
  const source = input.documents.map((doc) => ({ doc, pages: (doc.pages || []).map((page) => ({ page, score: overlap(`${topic} ${input.prerequisites?.join(' ') || ''}`, `${page.title || ''} ${page.text}`) })).filter((item) => item.score > 0).sort((a,b) => b.score-a.score) })).flatMap(({doc,pages}) => pages.slice(0,2).map(({page}) => ({doc,page}))).slice(0,3);
  const actions: RecoveryAction[] = [];
  (input.prerequisites || []).slice(0,3).forEach((prerequisite, index) => actions.push({ id:`prereq_${index}_${encodeURIComponent(prerequisite)}`, kind:'prerequisite', title:`Review prerequisite: ${prerequisite}`, reason:'Verified prerequisite relationship from the Knowledge Graph.', evidenceIds: input.concept.evidenceReferences?.slice(0,5) || [], completed:false }));
  source.forEach(({doc,page}, index) => actions.push({ id:`reading_${index}_${doc.id}_${page.pageNumber}`, kind:'reading', title:`Read ${doc.name} · ${page.citationLabel || `Page ${page.pageNumber}`}`, reason:'Selected by topic word overlap in extracted source text; check the passage before relying on it.', evidenceIds:[`${doc.id}:${page.pageNumber}`], sourceDocumentId:doc.id, completed:false }));
  actions.push({ id:'explain', kind:'explanation', title:`Ask Study AI to explain ${topic}`, reason:'Use the existing Study AI conversation and its document citations for guided hints.', evidenceIds, completed:false });
  actions.push({ id:'practice', kind:'practice', title:`Practice questions on ${topic}`, reason:`${relatedAttempts.length} saved assessment attempt(s) and NALI mastery estimate support targeted practice.`, evidenceIds, completed:false });
  const due = input.cards.filter((card) => (card.topic || card.subject) === topic && (!card.nextReviewDate || Date.parse(card.nextReviewDate) <= Date.now())).slice(0,10);
  actions.push({ id:'flashcards', kind:'flashcards', title:`Review ${due.length} due flashcard${due.length === 1?'':'s'}`, reason:'Existing SM-2 due dates are read as-is; opening cards is not counted as mastery evidence.', evidenceIds:due.map((card)=>card.id), completed:false });
  actions.push({ id:'reassessment', kind:'reassessment', title:`Reassess ${topic}`, reason:'Complete fresh Exam Arena practice to update NALI from answer evidence.', evidenceIds, completed:false });
  return { id:`recovery_${crypto.randomUUID()}`, ownerId:input.ownerId, topic, confidence:input.concept.confidence, evidenceIds, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString(), actions, status:'active' };
}
function overlap(query: string, text: string) { const tokens = [...new Set(query.toLowerCase().match(/[a-z0-9]{3,}/g) || [])]; const lower = text.toLowerCase(); return tokens.reduce((score, token) => score + (lower.includes(token)?1:0), 0); }
export function toggleRecoveryAction(ownerId:string, planId:string, actionId:string, completed:boolean) { const plans=readRecoveryPlans(ownerId); const plan=plans.find((item)=>item.id===planId); if(!plan) throw new Error('Recovery plan was not found.'); plan.actions=plan.actions.map((action)=>action.id===actionId?{...action,completed}:action); plan.updatedAt=new Date().toISOString(); plan.status=plan.actions.every((action)=>action.completed)?'completed':'active'; localStorage.setItem(key(ownerId),JSON.stringify(plans)); window.dispatchEvent(new Event('nexora:recovery-updated')); return plan; }
export async function getVerifiedPrerequisites(_ownerId:string, topic:string) {
  try {
    const graph = await knowledgeGraphService.retrieve(topic);
    if (!graph.useGraph) return [];
    const target = graph.nodes.find((node) => node.label.toLowerCase() === topic.toLowerCase());
    if (!target) return [];
    const ids = new Set(graph.edges.filter((edge) => edge.to_node_id === target.id && edge.verification_status === 'verified' && /prerequisite|requires/i.test(edge.relation_type)).map((edge) => edge.from_node_id));
    return graph.nodes.filter((node) => ids.has(node.id) && node.verification_status === 'verified').map((node) => node.label).slice(0,5);
  } catch { return []; }
}
