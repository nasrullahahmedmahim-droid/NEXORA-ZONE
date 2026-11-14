# NEXORA MEET Stage 1 — Deployment Checklist

## Before deploying

- [ ] Take and verify a restorable Supabase database backup.
- [ ] Review `supabase/migrations/20261114120000_whiteboards.sql`, `20261114153000_smart_board_guest_first.sql`, and `20261114180000_nexora_meet_private_realtime.sql` against the target project's PostgreSQL, RLS and Supabase Realtime configuration.
- [ ] Review the Realtime project setting for public channel access; private channels require the matching project configuration. Check effects on other NEXORA Realtime features before changing it.
- [ ] Apply reviewed migrations manually only after a verified database backup and project-owner approval.
- [ ] Configure local environment with the target Supabase URL and anon key without exposing secrets.
- [ ] Sign in with two test accounts and verify board creation, owner/member access, viewer/editor link permissions, revocation, concurrent edits, reconnect, and persisted canvas state.
- [ ] Verify PNG, SVG, native JSON exports and print-to-PDF in supported browsers.
- [ ] Check row-level security and private Realtime access with both allowed and denied accounts. The preflight note is not a database backup; obtain a verified, restorable backup first.
- [ ] Check the existing login, navigation, and application flows for regressions.
- [ ] Review the large whiteboard JavaScript bundle warning and decide whether further lazy-loading is needed for the target devices.

## Release

- [ ] Deploy through the project's approved release process after the checks above pass.
- [ ] Verify the deployed whiteboard using authenticated test accounts and confirm realtime sync and exports.
- [ ] Keep the database backup and this rollback guide available until the release is accepted.

No migration has been applied and no deployment has been performed in this Stage 1 implementation session.
