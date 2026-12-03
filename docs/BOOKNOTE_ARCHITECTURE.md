# Prompt 02: LLM BookNote

Status: implemented additively on 2026-12-02.

## Existing foundations reused

- `StudyWorkspace` remains the entry point and retains existing document tabs, authentication, upload, Drive-backed originals, split view, zoom, and per-account reading position.
- `documentService` extraction and `buildDocumentOutline` provide the existing page and section structure. The reader supports the document page model, including tables, formulas, visual notes, and source citations.
- The existing Tutor, `/api/ai/rag`, document retrieval, source citation, provider selection, and account ownership checks are reused. Optional reading-boundary filtering is applied to retrieval candidates for the attached document; it does not replace authorization.
- Flashcards are added to the existing flashcard library with source document and page citation metadata.
- Bookmarks, highlights, notes, progress, and concept extractions are stored locally under account and document IDs. Source-version changes retain old notes but clear version-sensitive progress and stop placing stale highlights on changed text.
- BookNote reading sessions emit the existing append-only NALI `document_studied` event when the feature flag is enabled; this is activity telemetry, not mastery evidence.

## User-visible work

- Reader outline, previous/next page, original PDF/image view, selectable extracted text, zoom, page citations, progress and time.
- Four-color highlights, passage and page notes, bookmarks, Markdown export, source-grounded AI prompts, formulas/figures explanation, concept extraction, and flashcard generation.
- Optional AI read-through cutoff that filters later pages before retrieval.

## Research and licensing

Reviewed on 2026-12-02. [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) and [Docling](https://github.com/docling-project/docling) (MIT) are appropriate upstream architecture references; NEXORA already has its own reader and extraction path, so no new dependency was added. [LORE](https://github.com/Jatin-Roopchandani/LORE) (MIT) informed the value of reader-local knowledge and source-linked notes. [ReadAny](https://github.com/codedogQBY/ReadAny) is GPL-3.0, so its code was not copied or used as a dependency. [LightRAG](https://github.com/HKUDS/LightRAG) was unnecessary for this feature; existing document retrieval already handles page citations. Reddit discussions were anecdotal and used only as operational context: [LORE reader discussion](https://www.reddit.com/r/selfhosted/comments/1y6lguq/lore_a_selfhostable_reader_that_turns_your_own/), [ReadAny discussion](https://www.reddit.com/r/DigitalEscapeTools/comments/1wejg78/readany_localfirst_ai_ebook_reader_with_private/), [RAG operational issues](https://www.reddit.com/r/Rag/comments/1u88gi7/what_actually_broke_when_we_took_rag_from_demo_to/).

## Changed files

- `src/services/bookNote.ts`: version-aware, account/document-scoped reader state and highlight rendering.
- `src/components/workspace/BookNoteReader.tsx`: BookNote UI and existing AI/flashcard connections.
- `src/components/workspace/StudyWorkspace.tsx`, `src/components/study/AiTutor.tsx`: reader integration and optional reading-boundary context.
- `src/services/api.ts`, `src/services/documents.ts`, `src/server/studyAiRoutes.ts`: optional retrieval filtering by the user-selected boundary.
- `src/services/naliIntegrations.ts`: BookNote page-study event integration enabled; unrelated planned modules remain off.
- `tests/booknote.test.ts`, `tests/nali-integrations.test.ts`.

## Validation

- `node node_modules/tsx/dist/cli.mjs --test tests/*.test.ts tests/*.test.tsx`: 98 passed.
- `node node_modules/typescript/bin/tsc --noEmit`: passed.
- `node node_modules/vite/bin/vite.js build`: passed; existing native-config and large-chunk warnings remain.
- `git diff --check`: passed.

Manual validation that needs a signed-in Supabase/Drive account was not available here. In particular, the end-to-end authenticated RAG read-boundary behavior should be checked in the running application with a real indexed document.
