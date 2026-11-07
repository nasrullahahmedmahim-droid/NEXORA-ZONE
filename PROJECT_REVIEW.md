# NEXORA — Product and engineering review

Review scope: current project source, Supabase SQL files, setup documents, and server logs observed during the local review. This is a small project with a broad feature set, so “complete” should be measured by dependable student workflows rather than more feature count.

## What is already here

- Study dashboard, course/syllabus planning, routines, focus sessions, saved notes, flashcards, exams, and question-bank tools.
- AI tutor and document tools behind the Express server, with OpenRouter and Gemini paths.
- Supabase sign-in/account snapshot sync, Realtime messaging, friend discovery, and friend chess.
- Optional, separate Google Drive backup for curated study data.
- A starter learning-intelligence service that records study/practice events and estimates topic mastery.

## Fixes made in this review

- Browser account sync now omits the user-entered AI API key and device-only integration settings. It also removes an excluded key from an existing remote snapshot the next time sync initializes.
- Account data updates merge non-conflicting storage keys across devices instead of replacing a whole snapshot when another device changes a different section. If both devices edit the same key, the active browser remains the winner.
- Signed-out or expired accounts clear account-owned browser data and rehydrate the guest view. Switching accounts waits for the account read before clearing the prior local snapshot.
- Every active panel remounts from storage after a remote snapshot is restored, so notes, flashcards, workspace, and study tools do not keep stale in-memory state.
- Removed the fake pre-created chess room so the app no longer introduces a fictitious student opponent.
- Added a modest per-network request limit to the shared AI API routes.
- Updated environment templates and setup/readiness/deployment notes.

## Required backend step

The running Supabase project returned missing-table errors for `learning_events` and `student_engagement_sessions`. Run `supabase/migrations/20261107_student_intelligence.sql` in that project. For a fresh setup, run `SUPABASE_ACCOUNT_SYNC.sql` and all versioned migrations in filename order. Other peer features also depend on their matching migration files.

The Supabase SQL Editor is currently at its sign-in page, so I could not apply the migration from this computer without your Supabase login. The migration file is in the renamed project once the folder move succeeds.

## Highest-value product improvements

1. **Make the existing learning signals useful.** Turn missed questions, due flashcards, weak topics, and deadlines into one clear next action and show why NEXORA chose it. The current roadmap is mostly deterministic scheduling; the mastery estimate is not yet a complete adaptive coach.
2. **Keep wellbeing student-led.** There is no mood feature now. If one is added, use a voluntary check-in students can skip, edit, delete, or disable. Do not infer emotions from typing, webcam, or passive usage, and do not present NEXORA as diagnosing mental health.
3. **Make data controls visible.** Add export/delete-account controls and a plain-language data map before a large public launch. Explain that engagement time counts visible and recently active use.
4. **Prepare for real hosting.** RAG document chunks and casual rooms live in one server process. They reset on restart and do not share state across server replicas. Move those to persistent storage before scaling.
5. **Polish delivery.** Run a focused mobile and keyboard/screen-reader review of auth, Settings, notes, flashcards, and Drive restore. These flows have not been tested in this review.

## Product focus

The strongest direction is a cozy, evidence-grounded study coach: notice what the student actually practiced, offer a short next step, explain the evidence, and keep control with the student. That is a more credible differentiator than claiming the app can read a student's mood.
