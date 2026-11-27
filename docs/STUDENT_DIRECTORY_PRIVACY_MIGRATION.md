# Student directory visibility migration

Migration: `supabase/migrations/20261127220000_student_directory_field_visibility.sql`

## Data source and access

- The directory lists confirmed Supabase accounts with a `last_sign_in_at` value, so existing students do not need to register again.
- Gmail is always returned to authenticated NEXORA students, as requested. It has no visibility toggle.
- Photo, full name, DIU ID, department, semester, and university are independently controlled by each student's saved preference. Hidden values are returned as `NULL` and are excluded from ordinary search matching.
- The authorized directory administrator can see all available fields when the authenticated JWT has `app_metadata.nexora_directory_admin = true`.
- Profile values are read from existing `nexora_user_data` snapshots, `nexora_messaging_profiles`, and Google auth metadata. The migration does not create or replace student records.
- Direct profile table reads remain limited to the student's own profile or conversation participants, with only safe display columns granted. Directory fields are served through authenticated RPCs.

## Admin claim

To grant the existing NEXORA project-owner account admin directory access, set this server-managed claim in that user's Supabase Auth **app_metadata**:

```json
{"nexora_directory_admin": true}
```

Do not place this claim in `user_metadata`; users can edit their own user metadata. The account must refresh its session after the claim is set.

## Apply and verify

The intended project reference is `iwgbsvhjdbfixkkblkpj`. Confirm the SQL Editor URL is for that reference before running the migration. The project does not expose `supabase_migrations.schema_migrations`, so its local migration ledger cannot establish application state; inspect the columns and RPCs directly before rerunning any SQL.

The migration is additive and idempotent for its columns, visibility backfill, policy, RPCs, and grants. It preserves the old `directory_visible` choice by carrying old visible profiles into the new name/photo toggles. Run it once in SQL Editor, then verify the six visibility columns, the preference and search RPCs, role-specific result filtering, and a PostgREST schema refresh.

Do not report admin roster, toggle, or two-account tests as complete until they have been run against real authenticated accounts.
