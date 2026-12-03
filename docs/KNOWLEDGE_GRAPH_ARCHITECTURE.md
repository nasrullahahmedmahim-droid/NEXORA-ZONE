# NEXORA Knowledge Graph

## Purpose and scope

Prompt 06 adds a reviewable, account-owned graph on top of the existing page-aware document RAG and NALI learning signals. It does not replace the document index or change ordinary chat retrieval. Graph retrieval runs only for relationship questions such as prerequisites, dependencies, or concept connections.

## Research and design choice

The prompt’s research review compared [LightRAG](https://github.com/HKUDS/LightRAG), [Microsoft GraphRAG](https://github.com/microsoft/graphrag), [LORE](https://github.com/Jatin-Roopchandani/LORE), and [Docling](https://github.com/docling-project/docling). NEXORA already has a document parser, page citations, hybrid RAG, Supabase/Postgres, NALI mastery, and an owner authenticated API. Those foundations support a small relational graph with explicit evidence and reviewer control more directly than adding a separate graph database or a second large indexing stack. The graph schema is compatible with the existing Supabase/Postgres deployment.

## Data flow

1. A signed in user selects a cloud indexed document page in the Learning Workspace.
2. The existing grounded document RAG is asked to emit strict JSON with a short list of typed nodes and edges. Each item must include a verbatim quote and page number; unsupported edges are explicitly disallowed.
3. The server checks the document owner, verifies each quote against an indexed chunk on the claimed page, and stores nodes, edges, and evidence with document/chunk foreign keys, extraction version, citation, confidence, and method.
4. New concepts and links stay candidates until the user verifies or rejects them. Duplicate canonical concepts merge by type, course scope, and normalized label. Re-ingestion preserves the user’s verification choice.
5. Relationship retrieval considers only verified nodes, edges, and evidence. Ordinary definition/lookup questions return to existing RAG.

## NALI connection

The workspace includes local NALI topic mastery as explicitly labeled context with probability, evidence count, confidence classification, and recency-bearing source state. It is not silently promoted to a source-verified graph fact. This preserves the distinction between document provenance and adaptive mastery estimates. Future event-backed graph evidence can be added without changing current document provenance semantics.

## Privacy and deletion

All three tables carry `user_id`, owner-only RLS, authenticated grants, and composite foreign keys to prevent cross-account graph links. API queries independently filter by authenticated owner. Evidence references both the owned document and its chunk and cascades when either is deleted. An evidence deletion trigger prunes graph edges and nodes that no longer have any evidence. Source-version replacement removes stale evidence while preserving the graph item if another source still supports it.

## Validation

`tests/knowledge-graph.test.ts` covers Unicode-aware duplicate keys, extraction schema and bounds, unsupported endpoints, and selective graph routing. The migration has not been applied to a remote Supabase project in this pass; authenticated data features become available after the later Supabase setup step. No graph quality or latency claim is made before a representative corpus is available.

## Limitations

Extraction remains model generated and can be wrong; exact quote matching, candidate status, and user review are deliberate safeguards. Current retrieval is a bounded one-hop expansion from matched verified concepts rather than an unrestricted traversal engine. The first implementation extracts per page to retain precise citations and keep request sizes bounded.
