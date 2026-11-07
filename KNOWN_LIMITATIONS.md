# NEXORA — Known limitations and next steps

## Setup issues found during the project review

- The running Supabase project returned “table not found” for learning_events and student_engagement_sessions. Run supabase/migrations/20261107_student_intelligence.sql in the same project to enable those writes. For a fresh setup, run SUPABASE_ACCOUNT_SYNC.sql and all versioned migrations in filename order.
- AI, Drive, messaging, and peer features depend on external configuration. The website can render while one or more services remain unavailable.
- Google OAuth in Testing mode only works for accounts listed as test users. Public use also needs the production origin and callback configured.

## Product and technical limits

- Learning activity is measured from visible/active usage and practice events. NEXORA does not currently track mood. If added, use an optional self-report, never infer a mental state from typing or usage, and let students skip, delete, and disable it.
- The roadmap builder uses saved study evidence and simple rules. The learning signals are not yet a fully adaptive tutor with evidence citations for each recommendation. A strong next feature is a small “why this next?” action card tied to actual missed questions, due cards, and upcoming deadlines.
- RAG document chunks and casual room state live in server memory. A restart or multiple server instances can lose or split that state. Persistent uploads, document indexing, and realtime room state need a shared store before scaling.
- AI request limits are per process and network address. Production hosting should use a shared rate limiter and authenticated quotas, especially if paid AI keys are enabled.
- The current project does not include a complete privacy policy, data export/deletion screen, or broad accessibility/mobile test pass. Add those before inviting a large student group.
- DIU ID and department fields are profile information; this app does not verify them against an official DIU registry.

