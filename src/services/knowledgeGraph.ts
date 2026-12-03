import { supabase } from './supabase';
import type { ExtractedKnowledgeEdge, ExtractedKnowledgeNode } from './knowledgeGraphModel';

async function graphRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!supabase) throw new Error('Sign in to use your private Knowledge Graph.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Sign in to use your private Knowledge Graph.');
  const response = await fetch(`/api/study-ai/knowledge-graph${path}`, {
    ...init,
    signal: init.signal || AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${session.access_token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers }
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 404 && payload.error === 'NEXORA API route not found.') throw new Error('Your running NEXORA server is outdated and has not loaded the Knowledge Graph endpoint. Restart the NEXORA server from this project, then reload the page.');
  if (!response.ok) throw new Error(payload.error || `Knowledge Graph request failed (${response.status}).`);
  return payload as T;
}

export interface KnowledgeGraphNode {
  id: string; label: string; normalized_label: string; node_type: string; course_id?: string | null;
  definition?: string | null; confidence: number; verification_status: 'candidate' | 'verified' | 'rejected';
}
export interface KnowledgeGraphEdge {
  id: string; from_node_id: string; to_node_id: string; relation_type: string; confidence: number;
  verification_status: 'candidate' | 'verified' | 'rejected';
}
export interface KnowledgeGraphEvidence {
  id: string; node_id?: string | null; edge_id?: string | null; document_id: string; page_number: number;
  citation: string; passage: string; confidence: number; verification_status: string;
}

export const knowledgeGraphService = {
  list: () => graphRequest<{ nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[]; evidence: KnowledgeGraphEvidence[] }>(''),
  ingest: (documentId: string, extraction: { nodes: ExtractedKnowledgeNode[]; edges: ExtractedKnowledgeEdge[] }) => graphRequest<{ nodes: number; edges: number; evidence: number }>('/ingest', { method: 'POST', body: JSON.stringify({ documentId, ...extraction }) }),
  review: (kind: 'node' | 'edge', id: string, status: 'candidate' | 'verified' | 'rejected') => graphRequest(`/review/${kind}/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  retrieve: (query: string) => graphRequest<{ useGraph: boolean; reason?: string; nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[]; evidence: KnowledgeGraphEvidence[] }>('/retrieve', { method: 'POST', body: JSON.stringify({ query }) })
};
