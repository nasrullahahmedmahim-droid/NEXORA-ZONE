# Study AI architecture review

## Current flow

1. The Study AI UI is routed by `App.tsx` and `StudyAISidebar.tsx` into Tutor, document tools, flashcards, notes, exam generation, Library, editor, and canvas views.
2. `documentService` hashes the upload, calls the authenticated `/api/study-ai/documents` route, and keeps the returned normalized pages in browser storage. The server verifies the bearer token, validates file bytes, extracts through `documentIntelligence.ts` and `documentExtractors.ts`, stores the original in private Supabase Storage, saves page metadata, and indexes structure-preserving chunks.
3. Tutor retrieval (`/api/study-ai/context`) verifies the conversation, document ownership, and attachment links, loads document chunks, then applies `retrieveHybridPassages` (explicit locations, question matching, broad sampling, BM25 and trigram relevance). The reader can instead send only the currently selected page.
4. Notes, exam, and flashcard generation can use `studyJobs.ts`; the worker calls existing AI routes and persists progress/results. The UI polls job state. Without the queue schema, the API falls back to synchronous endpoints.
5. MCQs currently bypass indexed retrieval: `McqPractice` sends a locally assembled citation-tagged text string to `/api/ai/mcqs`. The server extracts allowed citation labels with a regex and checks that returned labels exist in that list.
6. NALI collects events in `learningIntelligence.ts`, syncs authenticated user-scoped records, and updates mastery for `question_correct` / `question_incorrect`. Flashcards use existing SM-2 logic. Progress summary components share `progressMetrics.ts` and cloud snapshots.

## Evidence-backed bottlenecks and correctness gaps

- `GET /api/study-ai/documents` loaded up to 4,000 chunk rows even when `pages_data` already held the canonical extracted pages. This repeated transfer and reconstruction was removed for current documents; legacy rows without pages still use chunks.
- `/api/study-ai/context` retrieves up to 5,000 chunk bodies per request before in-memory ranking. Large libraries can make that response and ranking costly; changing it safely needs measured corpus sizes and retrieval-quality comparisons.
- `/api/ai/mcqs` validates citation-label membership, not whether the cited page contains supporting evidence. If any question has no valid citation, the whole batch fails. The error is real but the current contract is too weak for the user's requested evidence guarantee; no citation fix is claimed here.
- MCQ requests may carry up to 60,000 characters of document text through the job/API path. Other outputs also accept source text; shared cache reuse is partial and not consistently enforced across every subsection.
- PDF visual analysis is bounded to at most 20 flagged pages and parallel batches. Extraction reports expose warnings/status, but end-to-end timings for upload, extraction, indexing, retrieval, provider first token, and rendering are not yet recorded.
- `server.ts` keeps the AI rate-limit map in process memory and keys it with `req.ip`. There is no explicit proxy trust configuration; do not assume this is user-isolated on Render or shared across instances.
- Quiz Battle endpoints accept body-supplied identities and scores, expose question records including correct answers, use short random room codes, and keep room state in one process. Fixing this safely requires redesigning the answer/score exchange and confirming the intended authenticated player identity; no partial API patch was made.
- Quiz Battle sends `question_answered`, which does not update BKT. Its idempotency key is per student/question rather than per attempt, so a later attempt at the same question can be deduplicated. Server verification must be added before treating PvP results as verified NALI evidence.
- The directory SQL function originally searched/returned email, registration ID and department for any authenticated caller. The new additive privacy migration gates visibility by opt-in and returns only name/avatar; it has not been applied or integration-tested against any Supabase project.
- Student Workspace previously counted any session on consecutive device-local dates; Home/Profile use the shared 10-minute qualifying-session rule and selected timezone. Student Workspace now consumes the shared calculation and receives the selected timezone.

## Verification limits

There is no cold/warm workflow benchmark in this change. Do not infer speedup from code changes alone. Supabase migration state must be checked independently for each local, staging, and Render project before applying the privacy migration. Existing local tests do not exercise authenticated directory RPCs, Render request identity, or adversarial Quiz Battle authorization.
