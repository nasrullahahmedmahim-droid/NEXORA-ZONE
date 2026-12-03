# Prompt 04: AI Study Locker

Status: implemented as a voluntary commitment flow on 2026-12-02.

## Flow and integrity boundaries

- Study Locker opens inside the existing Study Workspace and uses the existing signed-in Supabase identity.
- Commitments store a goal, planned duration, course/topic, difficulty, optional document IDs, optional Pomodoro preset, optional camera-free Guardian signal, and standard/workspace/fullscreen mode.
- A server-authenticated `/api/study-ai/study-sessions` route verifies the bearer token, binds all database calls to that user's JWT/RLS, refuses a second active Locker row, validates state transitions, and uses compare-and-set on the prior status to handle concurrent tabs.
- Refresh recovers an active session. Pausing or hiding the page records interruption and later pause duration. Technical interruption does not mark failure.
- Fullscreen has a clear exit warning/options. It is a normal browser mode and cannot prevent browser closure, device switching, or shutdown.
- Commitment outcome, optional reflection/next step, optional evidence reference, and self-reported learning outcome are stored separately. No XP/streak is awarded, and timer minutes are not mastery evidence.
- Camera is not requested. Guardian mode currently records that the camera-free option was selected; it does not claim gaze/attention/comprehension sensing.
- Start/pause/resume/completion emit idempotent existing NALI activity events. The existing progress/session table supports tracker read models.

## Upstream comparison and licensing

Reviewed on 2026-12-02. [Focuser](https://github.com/aadeshrao123/Focuser) is a Rust/desktop plus extension blocker that can enforce OS/browser-level restrictions; that capability is intentionally not claimed for a web app. [FocusTide](https://github.com/Cryptoteep/focustide) is MIT and describes local timer/history analytics. [Study Session Tracker](https://github.com/SakifT/study-session-tracker) is a small browser timer/task-history reference. [Ashdeck](https://github.com/ashdeck/ashdeck) is AGPL-3.0 and includes blocking/productivity features; it was not copied or added as a dependency. Reddit links in the prompt are individual study-habit reports, treated as anecdotal rather than general evidence.

## Changed files

- `src/components/workspace/StudyLocker.tsx`, `src/components/workspace/StudyWorkspace.tsx`: commitment creation, resume, exit/reflect UI, and Workspace entry point.
- `src/services/studyLocker.ts`: signed-in API client and NALI lifecycle events.
- `src/server/studyAiRoutes.ts`, `src/server/studyLockerPolicy.ts`: owner-authenticated routes, transition policy, bounds, and pause accounting.
- `supabase/migrations/20261202133000_study_locker_sessions.sql`: session metadata, states, and one-active-session constraint.
- `src/services/naliIntegrations.ts`, `src/services/learningIntelligence.ts`: typed `study_locker` event integration.
- `tests/study-locker-policy.test.ts` and updated NALI integration test.

## Validation and setup

- Full suite: 104 passed; TypeScript check passed; `git diff --check` passed; production build passed with existing Vite config and large chunk warnings.
- Policy tests cover allowed/terminal transitions, interruption/resume, bounds, and clock reversal.
- Authenticated browser/database end-to-end tests need the SQL migration applied. It has only been added to the repository; no Supabase project was modified in this task.
