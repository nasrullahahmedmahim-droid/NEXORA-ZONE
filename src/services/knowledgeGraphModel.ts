export const KNOWLEDGE_NODE_TYPES = ['student','course','chapter','topic','concept','definition','formula','question','document','research_paper','flashcard','learning_objective'] as const;
export type KnowledgeNodeType = typeof KNOWLEDGE_NODE_TYPES[number];
export const KNOWLEDGE_RELATIONS = ['BELONGS_TO','CONTAINS','REQUIRES','EXPLAINS','APPEARS_IN','TESTS','REINFORCES','CITES','STRUGGLES_WITH','MASTERED'] as const;
export type KnowledgeRelation = typeof KNOWLEDGE_RELATIONS[number];
export function normalizeKnowledgeLabel(label: string): string { return label.normalize('NFKC').trim().toLocaleLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 180); }
export function canonicalKnowledgeKey(type: KnowledgeNodeType, label: string, courseId?: string): string { return `${type}:${courseId?.trim().toLocaleLowerCase() || 'general'}:${normalizeKnowledgeLabel(label)}`; }
export function shouldUseKnowledgeGraph(query: string): boolean { return /\b(prerequisites?|depends on|relationship|how .* relate|compare .* across|connect .* concept|multi[- ]?hop|what leads to|requires?|relate|related to|connection between|path from .* to)\b/i.test(query) || /\bhow (?:are|do|does)\b.+\b(?:related|connect|relate)\b/i.test(query); }
export interface ExtractedKnowledgeNode { label: string; type: KnowledgeNodeType; definition?: string; pageNumber: number; quote: string; confidence: number }
export interface ExtractedKnowledgeEdge { from: string; to: string; relation: KnowledgeRelation; pageNumber: number; quote: string; confidence: number }
const boundedConfidence = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
export function parseKnowledgeExtraction(answer: string): { nodes: ExtractedKnowledgeNode[]; edges: ExtractedKnowledgeEdge[] } {
  const cleaned = answer.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(cleaned);
  if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) throw new Error('The extraction did not return a node/relationship list.');
  const nodes: ExtractedKnowledgeNode[] = parsed.nodes.slice(0, 30).flatMap((item: any) => {
    const label = typeof item?.label === 'string' ? item.label.trim().slice(0, 120) : '';
    const type = KNOWLEDGE_NODE_TYPES.includes(item?.type) ? item.type : null;
    const pageNumber = Number(item?.pageNumber); const quote = typeof item?.quote === 'string' ? item.quote.trim().slice(0, 1200) : '';
    if (!label || !type || !Number.isInteger(pageNumber) || pageNumber < 1 || quote.length < 5 || /[\u0000-\u001f]/.test(quote)) return [];
    return [{ label, type, definition: typeof item.definition === 'string' ? item.definition.trim().slice(0, 700) : undefined, pageNumber, quote, confidence: boundedConfidence(item.confidence) }];
  });
  const edges: ExtractedKnowledgeEdge[] = parsed.edges.slice(0, 50).flatMap((item: any) => {
    const from = typeof item?.from === 'string' ? item.from.trim().slice(0, 120) : ''; const to = typeof item?.to === 'string' ? item.to.trim().slice(0, 120) : '';
    const relation = KNOWLEDGE_RELATIONS.includes(item?.relation) ? item.relation : null; const pageNumber = Number(item?.pageNumber); const quote = typeof item?.quote === 'string' ? item.quote.trim().slice(0, 1200) : '';
    if (!from || !to || normalizeKnowledgeLabel(from) === normalizeKnowledgeLabel(to) || !relation || !Number.isInteger(pageNumber) || pageNumber < 1 || quote.length < 5 || /[\u0000-\u001f]/.test(quote)) return [];
    return [{ from, to, relation, pageNumber, quote, confidence: boundedConfidence(item.confidence) }];
  });
  if (!nodes.length) throw new Error('No evidence-backed concepts were returned.');
  const known = new Set(nodes.map((node) => normalizeKnowledgeLabel(node.label)));
  return { nodes, edges: edges.filter((edge) => known.has(normalizeKnowledgeLabel(edge.from)) && known.has(normalizeKnowledgeLabel(edge.to))) };
}
