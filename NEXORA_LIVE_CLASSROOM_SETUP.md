# NEXORA Live Classroom setup

The application code now contains an authenticated classroom lobby/API, room membership and role checks, persistent room/chat/presentation/annotation records, LiveKit token issuance, camera/microphone/screen-share controls, normalized screen annotations, and an embedded view of the existing Excalidraw Smart Board. Production classroom data and media remain unavailable until the migrations and self-hosted LiveKit server are configured.

## Apply database migrations

Do not run these against a production database until you have reviewed the SQL and taken a backup. In the intended Supabase project's SQL Editor, apply the migrations in order:

1. `supabase/migrations/20261114120000_whiteboards.sql`
2. `supabase/migrations/20261114153000_smart_board_guest_first.sql`
3. `supabase/migrations/20261114180000_nexora_meet_private_realtime.sql`
4. `supabase/migrations/20261114190000_nexora_live_classroom.sql`
5. `supabase/migrations/20261114200000_nexora_whiteboard_owner_rls_fix.sql`
6. `supabase/migrations/20261114210000_nexora_classroom_presentation_studio.sql`

The existing whiteboard policies stay enabled. The owner RLS migration sets `owner_id` to default to `auth.uid()` and allows inserts only when the row owner matches the signed-in user. It does not disable RLS. The classroom API uses server-side service-role access only after validating the caller's Supabase bearer token and checking persisted membership/role. Never put `SUPABASE_SERVICE_ROLE_KEY` in a `VITE_` variable or frontend bundle.

To verify the whiteboard fix in SQL Editor:

```sql
select column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'nexora_whiteboards'
  and column_name = 'owner_id';

select policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'nexora_whiteboards'
order by policyname;
```

Expected: `owner_id` has default `auth.uid()`; RLS is enabled; the `nexora_whiteboards_create_owner` INSERT policy applies to `authenticated` and its `WITH CHECK` is `owner_id = auth.uid()`. The project repo and environment identify the intended project as `iwgbsvhjdbfixkkblkpj`; confirm the dashboard project ref before running SQL. This code change does not confirm that the migration has been applied or that the deployed project currently accepts inserts.

## Configure LiveKit Cloud or self-hosted LiveKit

Install the same values in the Express server environment (local `.env` for development and server-only environment variables in production):

```dotenv
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-livekit-api-key
LIVEKIT_API_SECRET=your-livekit-api-secret
```

For LiveKit Cloud, use the WebSocket URL, API key, and API secret from the LiveKit project settings. For self-hosting, use a publicly reachable domain with a trusted TLS certificate and configure the required signaling and media ports as described in [LiveKit ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/) and [self-hosted deployment](https://docs.livekit.io/transport/self-hosting/deployment/). Keep the API secret server-only in both cases. Set all three `LIVEKIT_*` variables in Render's server environment as well as the local `.env`; never commit their values or expose them as `VITE_` variables.

NEXORA's Render HTTP service is not itself the LiveKit SFU. LiveKit Cloud handles media hosting; for self-hosting, use infrastructure that supports its required public UDP/TCP networking and point `LIVEKIT_URL` to that service. If the variables are missing, classroom creation, joining, chat, and room details remain available while the interface reports that media is not configured.

## Local workflow

1. Ensure Supabase server values are present in `.env` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) and Vite values match the same project.
2. Apply the SQL migrations above to your development Supabase project.
3. Configure LiveKit Cloud or a reachable self-hosted LiveKit instance and the three server-only `LIVEKIT_*` variables.
4. Start NEXORA on port 3000 with the existing `npm run dev` launcher.
5. Sign in, open **LIVE CLASS**, create a room, and share its code/link. Students join with the code. Camera and microphone are off until each person enables them.
6. Present a board you own. NEXORA shares it read-only with room participants and embeds the current Smart Board workspace in the room. The underlying board scene continues to use its existing cloud persistence and Realtime collaboration.
7. When sharing a screen, the active host/teacher can use the pen, highlighter, eraser, arrow, rectangle, text, and laser tools. Annotation coordinates are normalized to the contained video, snapshots are version checked and persisted, and reliable LiveKit data messages deliver updates to connected participants.

Create, join, room details, chat, and leave do not require LiveKit. Only the separate media-token request reports missing LiveKit configuration; the UI keeps the classroom open and reports audio/video as unavailable without creating fake participants. If classroom tables are missing, create/join requests return the database error; apply the migrations before using rooms.

## Rollback

The classroom rollback is `supabase/rollbacks/20261114190000_nexora_live_classroom.down.sql`. It removes classroom, membership, chat, and presentation data. Export any data you need before running it. The whiteboard owner-policy rollback is `supabase/rollbacks/20261114200000_nexora_whiteboard_owner_rls_fix.down.sql`; it restores the prior no-default behavior while keeping RLS enabled.

## Verification limits

TypeScript, production bundling, and local authorization unit tests can run without the external services. Real multi-device media, browser device permissions, screen-share delivery, Supabase Realtime, migration execution, and the reported deployed whiteboard RLS failure still require the configured Supabase project, a reachable self-hosted LiveKit server, and actual authenticated accounts. Do not mark those workflows verified until they have been exercised.
