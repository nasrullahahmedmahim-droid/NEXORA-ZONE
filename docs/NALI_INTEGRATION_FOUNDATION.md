# NEXORA Prompt 01: NALI integration foundation

Status: implemented additively on 2026-12-02. No provider, authentication, AI gateway, document, or navigation replacement was introduced.

## Repository architecture audited

- Frontend entry: `src/main.tsx`, with application routing in `src/App.tsx`.
- Express backend and existing AI routes: `server.ts`; typed provider selection and fallback live in `src/server/aiProviders.ts`.
- Study AI server routes and ownership checks: `src/server/studyAiRoutes.ts`; document extraction/retrieval: `src/server/documentIntelligence.ts`, `src/server/documentExtractors.ts`, and `src/server/ragRetrieval.ts`.
- NALI event sync, bounded event history, account-scoped mastery, and persistent signals: `src/services/learningIntelligence.ts`. Event uploads derive `user_id` from the active Supabase session and are restricted by existing owner RLS.
- Deterministic BKT, recommendation ranking, memory ranking, and the validated event contract: `src/services/nali.ts`.
- Account-scoped student memory and mastery tables, event reliability, and RLS are defined in versioned migrations under `supabase/migrations/`.
- Existing NALI maintenance is in `scripts/nali-quality-job.mjs`; aggregate event processing and candidate gating are in `src/server/naliQuality.ts`.
- Existing tests: `tests/nali.test.ts`, `tests/nali-quality.test.ts`, plus Study AI and document tests.
- Deployment configuration uses the existing Node/Express application; the repo has no Render service manifest. Database changes must be applied to the intended Supabase projects separately.

## Decisions and research

| Approach | Evidence | Decision |
| --- | --- | --- |
| Keep the existing TypeScript BKT and NALI event model | `src/services/nali.ts` and `src/services/learningIntelligence.ts` already implement deterministic BKT, deduplication, bounded signal retrieval, and recommendations. | Selected. Add contracts and registry around it; keep event writes account-scoped. |
| Adopt a separate Python mastery model | [pyBKT](https://github.com/CAHLR/pyBKT) is MIT and supports BKT variants, but fitting is designed around Python tabular datasets. Its README says Python 3.10+ and that Windows may fall back to its slower pure-Python implementation. | Rejected as a runtime dependency: duplicates the existing BKT and adds a second runtime/service boundary without a measured need. |
| Use OATutor as a whole tutoring system/content source | [OATutor](https://github.com/CAHLR/OATutor) documents React, Firebase, BKT, and curated learning content; the README identifies CC BY 4.0 for its content. [OATutor Dynamic Hinting](https://github.com/CAHLR/OATutor-DynamicHinting) is a fork of that application. | Architecture reference only. Its Firebase/LTI assumptions and content attribution do not fit NEXORA's existing Supabase ownership and NALI paths; no source or content is copied. |
| Add graph RAG for cross-module signals | [LightRAG](https://github.com/HKUDS/LightRAG) is MIT and offers a Python service/SDK; its current README recommends its REST API for service integration. [Microsoft GraphRAG](https://github.com/microsoft/graphrag) is MIT and a graph-based RAG system. | Rejected for Prompt 01: neither is needed for typed learning-event integration, and either would add a separate retrieval/storage architecture. Existing page-aware RAG remains in place. |

The GitHub repositories were active and their documentation/release pages were reviewed on 2026-12-02. OATutor's README describes its paper and pilot history; this is a learning-science reference, not evidence that its implementation can replace NEXORA's tested behavior. No upstream code was copied. Reddit discussions were treated as anecdotes: they reinforce account isolation, bounded context, and measurable evaluation as operational concerns, but do not establish correctness. [production RAG failures](https://www.reddit.com/r/Rag/comments/1u88gi7/what_actually_broke_when_we_took_rag_from_demo_to/), [hybrid retrieval and evaluation](https://www.reddit.com/r/Rag/comments/1wvmja5/i_built_a_document_rag_chatbot_with_hybrid_search/), [post-retrieval grounding](https://www.reddit.com/r/Rag/comments/1uat047/your_rag_probably_didnt_fail_at_retrieval_it/).

## Added contracts

- `NaliEvent` carries a stable ID, authenticated owner, module/source, event type, timestamp, schema version, optional course/topic and idempotency key, bounded outcome fields, evidence, and evidence kind.
- `validateLearningEvent` checks the authenticated owner, known module, event-name format, timestamp, schema version, field bounds, and evidence size/serializability. It returns a normalized copy and does not mutate the submitted event.
- Existing event sync maps the active authenticated Supabase user to `user_id`, validates before upload, preserves retry/deduplication behavior, and uses insert-on-conflict-do-nothing semantics.
- `NALI_INTEGRATIONS` documents active integrations and planned module boundaries. New-module signal flags default off and do not gate or change existing NALI behavior.
- Existing profile, mastery, context, and recommendation paths remain the implementation; shared interfaces are additive.
- Migration `20261202120000_nali_event_immutability.sql` replaces broad event CRUD RLS with owner-only read/insert/delete and revokes update. Delete remains available for user privacy/data removal. There are no destructive table or data migrations.

## Files changed for Prompt 01

- `src/services/nali.ts`
- `src/services/naliIntegrations.ts`
- `src/services/learningIntelligence.ts`
- `supabase/migrations/20261202120000_nali_event_immutability.sql`
- `tests/nali-integrations.test.ts`
- `docs/NALI_INTEGRATION_FOUNDATION.md`
- `AGENTS.md`
- `TASK_STATE.md`

## Risks and rollout

- Apply the new migration to local/staging Supabase first. Existing learning-event synchronization has been changed to ignore duplicate rows, so it no longer needs update permission. Confirm the migration on each Supabase target before deploy.
- Historical rows remain unchanged. If an existing client depends on editing a learning event in place, it will now receive an authorization error; repository call sites were searched and event synchronization now uses append-only upserts.
- Browser authentication and account-scoped RLS remain the trust boundary. The client event's `studentId` is not used as the persisted database owner; the active Supabase session ID is.
- The new future-module flags are code defaults, not a remote flag service. Prompt implementations should only enable a flag alongside their own reviewed feature and tests.
- Rollback: revert the additive migration to restore the prior owner-all policy and UPDATE grant, then revert application code. No data rewrite is required.
- Real Supabase cross-account behavior and production deployment cannot be verified without the target project credentials and applying the migration.

## Validation

- `node node_modules/tsx/dist/cli.mjs --test tests` (PowerShell-expanded test file list) — passed (96 tests).
- `node node_modules/typescript/bin/tsc --noEmit` — passed.
- `node node_modules/vite/bin/vite.js build` — passed; Vite emitted its existing native-config and large-chunk warnings.
- `git diff --check` — passed.
- Attempting the same test command through `pnpm exec` was blocked because pnpm tried to create a symlink in its external workspace store; no dependency changes were made. Validation was then run through the installed local Node entry points.
- Supabase migration execution, authenticated cross-account integration checks, and Render deployment checks were not run because this checkout has no target project credentials/configuration.
