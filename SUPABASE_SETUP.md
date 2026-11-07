# NEXORA — Supabase setup

NEXORA uses Supabase for Google sign-in, account snapshots, messaging, learning records, friend discovery, and multiplayer chess. Run the SQL setup in the Supabase project whose URL is in the app environment.

## Google sign-in

1. Enable Google in Supabase Authentication → Providers.
2. In Google Cloud, keep the Supabase Auth callback URI on the OAuth client.
3. In Supabase Authentication → URL Configuration, set the site origin and allow the local origin http://localhost:3000/** plus each production origin.

## Database setup

1. Open Supabase SQL Editor.
2. Run SUPABASE_ACCOUNT_SYNC.sql once. It creates the owner-protected cross-device account snapshot.
3. Run every SQL file in supabase/migrations in filename order. These files create Drive backup, learning analytics, messaging, friend-discovery, and friend-chess tables and policies.
4. Runtime logs showed learning_events and student_engagement_sessions missing. Run 20261107_student_intelligence.sql in this project so learning events and engagement records can sync.
5. The messaging migration enables Realtime for messages. Friend discovery depends on the messaging tables, so keep filename order.

The old root-level SUPABASE_FRIEND_EMAIL_SEARCH.sql is a legacy copy of the friend lookup function. Do not run it separately after the versioned friend-discovery migration.

## Environment keys

Use the Supabase publishable key as VITE_SUPABASE_ANON_KEY in the browser. For Drive server requests, also set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY on the server. Never put the secret key in a VITE_ variable or commit it.

For Google Drive, follow GOOGLE_DRIVE_BACKUP_SETUP.md. For AI providers, follow AI_PROVIDER_SETUP.md.

