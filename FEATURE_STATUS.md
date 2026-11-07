# NEXORA — Feature and readiness map

This file describes code present in the project. “Implemented” does not mean a feature is ready on a fresh Supabase project; required migrations and provider credentials must also be configured.

| Area | Current implementation | Requirements / limits |
|---|---|---|
| Sign-in and account progress | Supabase Google OAuth; browser state snapshot sync; local logout cleanup | Requires Google provider setup and SUPABASE_ACCOUNT_SYNC.sql. Same-key conflicts across devices use the last active editor. |
| Dashboard and study planning | Courses, DIU-style curriculum starter, personal schedules, timers, weekly plans | Curriculum content is editable and should not be presented as an official DIU syllabus without verification. |
| Study tools | Tutor, document parsing/Q&A, notes, flashcards, MCQ generation/practice | Requires an AI provider. Model availability and free-tier limits can change. |
| Learning intelligence | Practice/study events, Bayesian topic estimates, activity-time analytics, evidence-based roadmap inputs | Cloud event tables require 20261107_student_intelligence.sql. Mastery estimates are not a diagnosis or a complete measure of learning. |
| Question bank and routine | External DIU QBank proxy and locally served routine data | Depends on upstream services and the quality/availability of their data. |
| Messaging and student discovery | Supabase participant-scoped messaging and email-based lookup | Requires messaging and friend-discovery migrations, Auth, RLS, and Realtime. |
| Chess with friends | Supabase-persisted friend challenges; server-hosted casual rooms | Requires 20261110100000_nexora_friend_chess.sql. Casual server rooms are in memory and reset when the server restarts. |
| Google Drive backup | Separate OAuth grant, encrypted refresh token in Supabase, latest JSON per study section | Requires 20261107_drive_backup.sql, a valid server Supabase secret, Google Drive API, and OAuth redirect configuration. |
| AI and API protection | Server-side provider calls; request limits by network address | Limits are in memory and per server process. A public multi-instance deployment needs shared rate limiting and authenticated per-user quotas. |

