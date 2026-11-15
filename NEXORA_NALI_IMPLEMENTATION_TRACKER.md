# NALI implementation tracker

Updated: 2026-11-15

## Advanced document intelligence progress

- Completed: audited existing OpenRouter/Gemini extraction paths and preserved their configured provider behavior.
- Completed: DOCX parsing now retains heading sections, paragraph order, list markers, table rows and original text separately from normalized search text; embedded drawings are reported as detected but not visually analyzed.
- Completed: document outline and extraction coverage UI lists every stored page/slide/section, detected tables/formula signals/embedded visuals, and unavailable text.
- Completed: user-selectable RAG depth (quick, normal, detailed, deep academic, exam, critical) is passed into grounded server prompts.
- Completed: complete-document walkthrough processes pages in original order, five per click, saves each page result and coverage state per account/document locally, resumes after provider failure, and flags unreadable pages.
- Completed: Markdown renderer supports fenced code, nested list indentation, blockquotes, horizontal rules, six heading levels, tables and LaTeX text rendering.
- Partially completed: PDF scan OCR and PPTX/image vision use configured provider paths with explicit limitations; DOCX embedded visuals are detected but not sent for visual analysis. No OCR/vision capability is claimed beyond those paths.
- Partially completed: Notes and flashcards already chunk across full extracted source; complete walkthrough output is saved locally. Generated notes/cards/quizzes do not yet share a full canonical document knowledge map and provenance system end to end.
- Not started: durable cloud walkthrough/coverage storage, verified semantic section map, dense/vector retrieval and RRF, end-to-end 15-page real PDF acceptance evaluation, and measured extraction/answer quality.

## Phase 1 — Architecture and audit

- Completed: inspected app routes/components, Supabase migration/RLS patterns, Tutor provider path, existing learning intelligence, document and study module services.
- Completed: architecture map in `NEXORA_NALI_ARCHITECTURE.md`.

## Phase 2 — NALI foundation

- Completed: shared typed NALI event contract and validation helper.
- Completed: BKT update with learning, forgetting, slip, guessing, difficulty adjustment, duplicate evidence handling, separate confidence and mastery.
- Partially completed: existing owner-scoped `learning_events` and mastery tables reused; browser persistence scoped per local profile.
- Completed: additive RLS-protected semantic/episodic/procedural memory storage and verified concept prerequisite catalog migration with rollback.
- Not started: centralized server event endpoint / authoritative server validation; existing callers still write via Supabase client under RLS.

## Phase 3 — Decision and memory intelligence

- Completed: deterministic explainable recommendation scoring and reason generation.
- Partially completed: bounded persistent memory API; module callers do not yet curate and retrieve all four memory classes.
- Partially completed: prerequisite-aware ranking supports verified links, but no verified concept graph data is present.
- Not started: measured recommendation or retrieval evaluation dataset.

## Phase 4 — Cross-module integration

- Partially completed: exam answer outcomes and flashcard review grades update shared topic mastery; Tutor reads bounded local learning signals; existing modules continue emitting activity.
- Not started: canonical concept metadata and verified outcomes across every module; server-side cloud event hydration on Tutor startup; persistent SM-2 review history table.
- Blocked by configuration: Drive/OnlyOffice/Canva complete operational integration depends on external OAuth/service credentials and deployment configuration.

## Phase 5 — Integration scenarios

- Partially completed: deterministic unit checks cover BKT, duplicate evidence, mastery confidence, prerequisite reasons, owner validation and SM-2.
- Completed: document walkthrough/DOCX extraction and existing document intelligence tests pass (24 total across four test files).
- Not started: six end-to-end cross-module scenarios against real Supabase services. Credentials/schema access are not available in this workspace.
- Required follow-up: tests for cross-account isolation, duplicates, contradictions, missing data, unauthenticated calls and reauthentication persistence.

## Phase 6 — Local verification

- Completed: TypeScript check via installed Node tool (`tsc --noEmit`).
- Completed: production frontend build via installed Vite tool.
- Completed: TypeScript check after document intelligence updates.
- Completed: `tests/nali.test.ts`, document intelligence, walkthrough, and DOCX structure tests (24/24 pass).
- Completed: local `/api/health` reports OK, configured OpenRouter/Groq provider names, and browser loads `/study-ai?tool=document` with the depth selector.
- Not run: real provider/model calls, a real 15-page PDF walkthrough, browser network/console inspection with a document, and authenticated Supabase RLS verification.
- Not started: browser network/console and authenticated Supabase RLS verification.
- Not started: production Tutor regression check.

## Phase 7 — Production readiness

- Not started: deployment report. No production deployment performed.

## Limitations

This is a foundation and partial integration, not complete NALI. No benchmark results are claimed. Existing local event/mastery data is retained; profile-scoped keys prevent cross-profile reads going forward. Cloud records remain governed by Supabase RLS, and new table persistence requires applying the additive migration.

The latest implementation is local and has not been deployed. The previous NALI commit exists locally, but GitHub push failed because no usable GitHub CLI/Git credential was available. The public Render URL therefore does not yet contain these changes.
