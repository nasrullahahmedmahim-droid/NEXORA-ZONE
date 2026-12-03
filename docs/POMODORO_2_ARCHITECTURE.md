# Prompt 03: Pomodoro 2.0

Status: implemented additively on 2026-12-02.

## Architecture

- Replaced the timer's animation-frame accumulated counter with `src/services/pomodoroEngine.ts`, a deterministic timestamp-based model. `startedAt`, `endsAt`, `pausedAt`, `accumulatedPauseMs`, and `elapsedBeforeRunMs` are persisted per account. `setInterval` updates display only; deadlines determine remaining time and completion.
- Running sessions recover after reload and completion is idempotent across tabs using the owner-scoped saved record. Visibility/focus events refresh the display after throttling/sleep. An offline session remains saved locally and existing NALI event outbox queues lifecycle events for a future authenticated sync.
- The UI supports Deep Focus, Quick Focus, Revision, Exam Prep, Problem Solving, and Custom presets, task/course/topic association, optional energy and difficulty inputs, completion feedback, interruption notes, and optional break recommendations.
- Recommendations use transparent rules. Until three completed personal sessions exist, the selected preset is used. Afterward the median of up to twelve of the student's own completed sessions is adjusted by optional energy/difficulty. No ML claim is made.
- Completed focus blocks are passed through the existing `StudySession` history callback. Typed start, pause, resume, and completion events use NALI's existing account-verified outbox. Timer duration is never recorded as mastery evidence.

## Upstream comparison and license review

Reviewed on 2026-12-02: [FocusTide](https://github.com/Cryptoteep/focustide) is MIT and documents local-first timer/history analytics; [Study Session Tracker](https://github.com/SakifT/study-session-tracker) documents a timestamp-based reload-safe countdown and course/task summaries; [StudyCycle](https://github.com/BitDevelopersLLC/StudyCycleApp) is GPL-3.0; [Focuser](https://github.com/aadeshrao123/Focuser) provides privileged app/site blocking, which is outside a web timer's honest capabilities. These were architecture references only; no code was copied and no dependency was added. The user's linked Reddit posts describe personal habits and one author's session analysis; these are anecdotal and do not validate a universal ideal focus duration. Recommendations remain optional and personalized only from the user's own completed timer history.

## Changed files

- `src/services/pomodoroEngine.ts`: presets, timestamp transitions, recovery, interruption logs, deterministic personal-history recommendation.
- `src/components/home/StudyTimer.tsx`, `src/App.tsx`: adaptive timer UI and current profile owner wiring.
- `src/services/learningIntelligence.ts`: typed Pomodoro event helper through the existing outbox.
- `tests/pomodoro-engine.test.ts`.

## Validation

- `node node_modules/tsx/dist/cli.mjs --test tests/pomodoro-engine.test.ts`: 4 passed.
- Full repository suite before final timer adjustments: 101 passed (the added fourth engine test was run separately afterward).
- TypeScript check and production Vite build passed. Existing Vite native-config and large-chunk warnings remain.
- Timer model tests cover pause/resume, timestamp drift independence, overdue recovery/idempotence, interruption logging, bounds, and recommendation threshold. Real browser sleep/timezone behavior and multi-device cloud recovery require manual checks; active timer state is local to that browser and is not synced as an active timer to Supabase.
