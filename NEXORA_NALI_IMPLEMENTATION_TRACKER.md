# NALI implementation tracker

Updated: 2026-11-15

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
- Not started: six end-to-end cross-module scenarios against real Supabase services. Credentials/schema access are not available in this workspace.
- Required follow-up: tests for cross-account isolation, duplicates, contradictions, missing data, unauthenticated calls and reauthentication persistence.

## Phase 6 — Local verification

- Completed: TypeScript check via installed Node tool (`tsc --noEmit`).
- Completed: production frontend build via installed Vite tool.
- Completed: `tests/nali.test.ts` (4/4 pass).
- Not run: existing classroom/document suites; browser network/console and authenticated Supabase RLS verification.
- Not started: browser network/console and authenticated Supabase RLS verification.
- Not started: production Tutor regression check.

## Phase 7 — Production readiness

- Not started: deployment report. No production deployment performed.

## Limitations

This is a foundation and partial integration, not complete NALI. No benchmark results are claimed. Existing local event/mastery data is retained; profile-scoped keys prevent cross-profile reads going forward. Cloud records remain governed by Supabase RLS, and new table persistence requires applying the additive migration.
