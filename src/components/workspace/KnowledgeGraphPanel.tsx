import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, GitBranch, LoaderCircle, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import type { DocumentItem } from '../../types';
import { apiService } from '../../services/api';
import { knowledgeGraphService, type KnowledgeGraphEdge, type KnowledgeGraphEvidence, type KnowledgeGraphNode } from '../../services/knowledgeGraph';
import { parseKnowledgeExtraction } from '../../services/knowledgeGraphModel';

interface Props { ownerId: string; documents: DocumentItem[]; masteryTopics: Array<{ topicId: string; probability: number; confidence: number; evidenceCount: number; classification: string }> }

export const KnowledgeGraphPanel: React.FC<Props> = ({ ownerId, documents, masteryTopics }) => {
  const available = useMemo(() => documents.filter((doc) => doc.parsedStructure?.cloudIndexed && doc.pages?.length), [documents]);
  const [documentId, setDocumentId] = useState(''); const [pageNumber, setPageNumber] = useState(1);
  const [nodes, setNodes] = useState<KnowledgeGraphNode[]>([]); const [edges, setEdges] = useState<KnowledgeGraphEdge[]>([]); const [evidence, setEvidence] = useState<KnowledgeGraphEvidence[]>([]);
  const [question, setQuestion] = useState(''); const [graphResult, setGraphResult] = useState<{ nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[]; evidence: KnowledgeGraphEvidence[] } | null>(null);
  const [status, setStatus] = useState(''); const [busy, setBusy] = useState(false); const [loadError, setLoadError] = useState('');
  const document = available.find((item) => item.id === documentId);
  const refresh = useCallback(async () => {
    if (ownerId === 'guest') { setNodes([]); setEdges([]); setEvidence([]); return; }
    try { const data = await knowledgeGraphService.list(); setNodes(data.nodes); setEdges(data.edges); setEvidence(data.evidence); setLoadError(''); }
    catch (cause) { setLoadError(cause instanceof Error ? cause.message : 'Could not load the graph.'); }
  }, [ownerId]);
  useEffect(() => { void refresh(); }, [refresh]);

  const extract = async () => {
    if (!document) return;
    setBusy(true); setStatus('Extracting concepts and relationships from the selected page…'); setLoadError('');
    try {
      const page = document.pages.find((item) => item.pageNumber === pageNumber) || document.pages[pageNumber - 1];
      const text = String(page?.text || '').slice(0, 16000);
      if (text.trim().length < 40) throw new Error('This page has too little extracted text to build grounded graph evidence.');
      const citation = page?.citationLabel || page?.title || `${document.name}, page ${pageNumber}`;
      const prompt = `Extract a small, high precision knowledge graph from ONLY the supplied source page. Return strict JSON and nothing else in this schema: {"nodes":[{"label":"...","type":"concept|topic|definition|formula|chapter|learning_objective","definition":"...","pageNumber":${pageNumber},"quote":"verbatim contiguous source text","confidence":0.0}],"edges":[{"from":"exact node label","to":"exact node label","relation":"REQUIRES|EXPLAINS|CONTAINS|BELONGS_TO|APPEARS_IN|TESTS|REINFORCES|CITES","pageNumber":${pageNumber},"quote":"verbatim contiguous source text that explicitly supports this relation","confidence":0.0}]}. Return at most 12 nodes and 16 edges. Every node and edge must have a verbatim quote from this page. Do not infer unstated relationships. Use no more than one sentence for a definition. If no graph can be supported, return empty arrays. Source citation: ${citation}.`;
      const answer = await apiService.queryDocumentRag({ query: prompt, docId: document.id, studentId: ownerId, docTitle: document.name, targetPage: pageNumber, pages: [{ pageNumber, citationLabel: citation, title: page?.title, text }], selectedPageContent: text });
      const parsed = parseKnowledgeExtraction(answer.answer);
      const result = await knowledgeGraphService.ingest(document.id, parsed);
      setStatus(`Saved ${result.nodes} concepts, ${result.edges} relationships, and ${result.evidence} source citations for review.`);
      await refresh();
    } catch (cause) { setStatus(''); setLoadError(cause instanceof Error ? cause.message : 'Could not extract source concepts.'); }
    finally { setBusy(false); }
  };
  const review = async (kind: 'node' | 'edge', id: string, verification_status: 'verified' | 'rejected') => {
    setBusy(true); try { await knowledgeGraphService.review(kind, id, verification_status); await refresh(); }
    catch (cause) { setLoadError(cause instanceof Error ? cause.message : 'Could not save the review.'); }
    finally { setBusy(false); }
  };
  const retrieve = async () => {
    setBusy(true); setGraphResult(null); setLoadError('');
    try { const result = await knowledgeGraphService.retrieve(question); if (!result.useGraph) { setStatus(result.reason || 'Use regular document search for this question.'); return; } setGraphResult({ nodes: result.nodes, edges: result.edges, evidence: result.evidence }); setStatus(result.edges.length ? `Found ${result.edges.length} verified graph relationships with supporting passages.` : 'No reviewed relationships match this question yet.'); }
    catch (cause) { setLoadError(cause instanceof Error ? cause.message : 'Could not search graph relationships.'); }
    finally { setBusy(false); }
  };
  const visibleNodes = graphResult?.nodes || nodes; const visibleEdges = graphResult?.edges || edges; const visibleEvidence = graphResult?.evidence || evidence;
  const nodeById = new Map(nodes.map((item) => [item.id, item])); const citationsFor = (kind: 'node' | 'edge', id: string) => evidence.filter((item) => kind === 'node' ? item.node_id === id : item.edge_id === id);

  return <section className="space-y-5 rounded-3xl border border-slate-800 bg-slate-900/80 p-5 sm:p-7">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
      <div><div className="flex items-center gap-2 text-white"><GitBranch className="h-5 w-5 text-cyan-300"/><h3 className="text-base font-bold">Knowledge Graph</h3></div><p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">Source grounded concepts and relationships. New items stay as candidates until you review them. NALI mastery is shown separately as local learning evidence.</p></div>
      <button onClick={() => void refresh()} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5"/>Refresh</button>
    </header>
    {ownerId === 'guest' ? <p className="rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-xs text-amber-200">Sign in to store a private, account-owned Knowledge Graph.</p> : <>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_140px_auto]">
        <select aria-label="Source document" value={documentId} onChange={(event) => { setDocumentId(event.target.value); setPageNumber(1); }} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"><option value="">Choose a cloud-indexed document</option>{available.map((doc) => <option key={doc.id} value={doc.id}>{doc.name}</option>)}</select>
        <input aria-label="Page number" type="number" min={1} max={document?.pageCount || 1} value={pageNumber} onChange={(event) => setPageNumber(Math.max(1, Number(event.target.value) || 1))} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"/>
        <button onClick={() => void extract()} disabled={!document || busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40">{busy ? <LoaderCircle className="h-4 w-4 animate-spin"/> : <GitBranch className="h-4 w-4"/>}Extract page graph</button>
      </div>
      {!available.length && <p className="text-xs text-slate-400">Upload and cloud-index a document before extracting graph evidence.</p>}
      <div className="grid gap-2 md:grid-cols-[1fr_auto]"><input value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void retrieve(); }} placeholder="Ask how concepts relate or what a prerequisite is…" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"/><button onClick={() => void retrieve()} disabled={busy || !question.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 px-4 py-2.5 text-xs text-indigo-200 disabled:opacity-40"><Search className="h-4 w-4"/>Search relationships</button></div>
    </>}
    {status && <p role="status" className="rounded-xl border border-cyan-900 bg-cyan-950/20 p-3 text-xs text-cyan-200">{status}</p>}
    {loadError && <p role="alert" className="rounded-xl border border-rose-900 bg-rose-950/20 p-3 text-xs text-rose-200">{loadError}</p>}
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-3"><h4 className="text-xs font-bold uppercase tracking-wide text-slate-300">Concepts · {visibleNodes.length}</h4>{visibleNodes.map((node) => { const cites = visibleEvidence.filter((item) => item.node_id === node.id); return <article key={node.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><span className="font-semibold text-white">{node.label}</span><span className="ml-2 text-[10px] uppercase text-slate-500">{node.node_type}</span><span className={`ml-2 text-[10px] ${node.verification_status === 'verified' ? 'text-emerald-300' : node.verification_status === 'rejected' ? 'text-rose-300' : 'text-amber-300'}`}>{node.verification_status}</span></div>{node.verification_status !== 'rejected' && <span className="flex gap-1"><button title="Verify concept" onClick={() => void review('node', node.id, 'verified')} disabled={busy} className="rounded border border-emerald-900 px-2 py-1 text-emerald-300"><Check className="h-3 w-3"/></button><button title="Reject concept" onClick={() => void review('node', node.id, 'rejected')} disabled={busy} className="rounded border border-rose-900 px-2 py-1 text-rose-300"><X className="h-3 w-3"/></button></span>}</div>{node.definition && <p className="mt-1 text-xs text-slate-300">{node.definition}</p>}{cites.map((source, index) => <blockquote key={`${source.id}-${index}`} className="mt-2 border-l-2 border-cyan-800 pl-2 text-[11px] text-slate-400">“{source.passage}” <span className="text-cyan-300">{source.citation}</span></blockquote>)}</article>})}{!visibleNodes.length && <p className="text-xs text-slate-500">No concepts yet. Extract from a cloud-indexed document page.</p>}</div>
      <div className="space-y-3"><h4 className="text-xs font-bold uppercase tracking-wide text-slate-300">Relationships · {visibleEdges.length}</h4>{visibleEdges.map((edge) => { const cites = visibleEvidence.filter((item) => item.edge_id === edge.id); return <article key={edge.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="flex items-start justify-between gap-2"><div className="text-xs text-white">{nodeById.get(edge.from_node_id)?.label || 'Concept'} <span className="text-cyan-300">{edge.relation_type}</span> {nodeById.get(edge.to_node_id)?.label || 'Concept'}<div className="mt-1 text-[10px] text-slate-500">{edge.verification_status}</div></div>{edge.verification_status !== 'rejected' && <span className="flex gap-1"><button title="Verify relationship" onClick={() => void review('edge', edge.id, 'verified')} disabled={busy} className="rounded border border-emerald-900 px-2 py-1 text-emerald-300"><Check className="h-3 w-3"/></button><button title="Reject relationship" onClick={() => void review('edge', edge.id, 'rejected')} disabled={busy} className="rounded border border-rose-900 px-2 py-1 text-rose-300"><X className="h-3 w-3"/></button></span>}</div>{cites.map((source, index) => <blockquote key={`${source.id}-${index}`} className="mt-2 border-l-2 border-indigo-800 pl-2 text-[11px] text-slate-400">“{source.passage}” <span className="text-indigo-300">{source.citation}</span></blockquote>)}</article>})}{!visibleEdges.length && <p className="text-xs text-slate-500">No relationships yet. Extract a source page and review candidate links.</p>}</div>
    </div>
    <div className="rounded-xl border border-indigo-900/60 bg-indigo-950/15 p-4"><h4 className="flex items-center gap-2 text-xs font-bold text-indigo-200"><ShieldCheck className="h-4 w-4"/>NALI mastery context</h4><p className="mt-1 text-[11px] text-slate-400">These local mastery signals are not presented as source verified graph claims.</p><div className="mt-3 flex flex-wrap gap-2">{masteryTopics.slice(0,12).map((topic) => <span key={topic.topicId} className="rounded-lg border border-indigo-900 bg-slate-950/60 px-2.5 py-1.5 text-[10px] text-slate-300">{topic.topicId} · {Math.round(topic.probability * 100)}% mastery · {topic.evidenceCount} attempts · {topic.classification}</span>)}{!masteryTopics.length && <span className="text-[10px] text-slate-500">No NALI topic evidence recorded yet.</span>}</div></div>
  </section>;
};
