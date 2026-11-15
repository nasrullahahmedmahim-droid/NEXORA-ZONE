# NEXORA NALI architecture map

## Existing platform

- React/TypeScript frontend with an Express/Vite server (`src/App.tsx`, `server.ts`).
- Supabase Auth and anonymous-key client (`src/services/supabase.ts`); account-owned tables rely on RLS.
- Existing learning foundation in `src/services/learningIntelligence.ts` and migration `20261107_student_intelligence.sql`: learning events, sessions, topic mastery, recommendations, syllabus progress, QBank progress.
- Academic events are produced by `src/services/academic.ts`; exam practice is `McqPractice.tsx`; flashcards, notes, documents and Tutor are under `src/components/study/`.
- Tutor uses the existing provider-backed streaming path (`apiService`/`aiStream`) and assembles a bounded recent conversation plus local learning signals. Its provider configuration is unchanged.
- Document extraction and retrieval live in `documentExtractors.ts`, `documents.ts`, `documentContext.ts`, and `DocumentWorkspace.tsx`; library/Drive in `studyLibrary.ts` and Drive integration.
- ONLYOFFICE/Canva entry points exist under `components/integrations`; their actual capabilities depend on configured external services.
- The document pipeline includes OpenRouter/Gemini parse paths in `server.ts`, page-aware local RAG in `documentContext.ts`, and an account/document-local resumable walkthrough in `documentWalkthrough.ts`.

## NALI service boundaries

- `src/services/nali.ts`: shared event contract, input validation helper, BKT with forgetting/slip/guess/learning and evidence confidence, deterministic explainable recommendation scoring, SM-2 scheduling.
- `src/services/learningIntelligence.ts`: compatibility facade for the current app, local fallback, auth-owner checked Supabase persistence, mastery updates, bounded memory persistence/retrieval, recommendation access.
- `student_topic_mastery_states`, `learning_events`, and `student_recommendations` are reused. Migration `20261115120000_nali_shared_memory.sql` adds only owner-scoped persistent memory and a verified prerequisite relationship catalog; rollback is provided.
- Client-submitted events are not a trusted server attestation. RLS enforces account ownership; mastery is derived from app-verified practice results, never generated Tutor prose or generated notes.

## Data flow and current coverage

Verified exam answers and flashcard grades update the same topic mastery model. Tutor reads bounded mastery and recent activity context while preserving the existing live provider. Notes, document activity, study sessions and other existing modules emit activity events, but not all have verified outcomes or canonical concept IDs. Recommendation ranking only uses concepts with evidence and gives a reason; verified prerequisite links are available but no unverified curriculum graph is seeded.

DOCX extraction now preserves ordered headings, paragraphs, lists, and table rows in sections; it stores normalized text separately and reports embedded images as detected without claiming they were visually interpreted. PPTX and PDF have existing configured-provider vision paths with bounded pages/images and warnings. The document outline and walkthrough ledger distinguish extracted, unreadable, pending, and explained locations. Full walkthrough requests trigger up to five sequential page-grounded AI requests per batch, and store completed sections in the account-scoped browser localStorage for continuation. This is not cloud-persistent and does not prove mastery.

## External service constraints

Drive, Supabase, Google OCR, ONLYOFFICE and Canva functionality depends on configured account credentials, schemas, OAuth scopes, and service instances. This implementation does not fabricate availability or call paid providers unexpectedly. Apply the included migration through the established Supabase migration workflow before expecting memory rows or concept links to persist remotely.
