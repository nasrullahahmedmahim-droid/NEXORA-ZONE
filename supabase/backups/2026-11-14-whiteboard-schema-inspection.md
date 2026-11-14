# Whiteboard database preflight (read-only)

This is an inspection note, not a restorable database backup. It records only metadata observed in the Supabase SQL Editor. No user rows were exported.

- Dashboard project: `iwgbsvhjdbfixkkblkpj` (the same project configured for this NEXORA workspace).
- `public.nexora_whiteboards.owner_id` default: `auth.uid()`.
- `public.nexora_whiteboards` INSERT policy: `nexora_whiteboards_create_owner`, role `authenticated`, `WITH CHECK (owner_id = auth.uid())`.
- The table also has owner-scoped SELECT/UPDATE/DELETE policies and an editor UPDATE policy.
- `realtime.messages` had no existing RLS policies when inspected. Private broadcast/presence cannot be enabled safely until the additive policy migration is reviewed and manually applied.
- Existing whiteboard tables and policies are defined in `supabase/migrations/20261114120000_whiteboards.sql`; the working tree also contains a follow-up migration that sets the owner default and publication membership.

No verified `pg_dump`, Supabase backup, or full schema export was available through the connected tooling. Therefore no database migration was applied. Obtain and verify a restorable Supabase backup before applying any migration.
