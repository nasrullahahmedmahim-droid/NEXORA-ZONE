# NEXORA — Deployment guide

NEXORA is a full-stack Node.js / Express app that serves its React frontend and API routes together.

## Build and run

1. Install dependencies with npm install.
2. Build the client with npm run build.
3. Start the server with npm start.

The Express server serves the production files from dist and hosts the /api routes. Deploy the Node server and frontend together; a static-only deployment does not provide AI, Drive, question-bank proxy, or peer endpoints.

## Environment values

Browser-visible build values:
- VITE_SUPABASE_URL: Supabase project URL.
- VITE_SUPABASE_ANON_KEY: Supabase publishable key.

Server-only values:
- PORT and production APP_URL.
- OPENROUTER_API_KEY or GEMINI_API_KEY for AI.
- For Drive: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and a stable 64-character hex DRIVE_TOKEN_ENCRYPTION_KEY.

Never add a server secret under a VITE_ variable. Store production secrets in the hosting provider’s secret manager. Apply SUPABASE_ACCOUNT_SYNC.sql and the versioned SQL migrations before enabling cloud features. Set the production Drive redirect to APP_URL/api/drive/oauth/callback and add the production site origin in Supabase and Google OAuth settings.

## Before inviting a large group

Move document chunks and casual room state from process memory to shared storage, use shared rate limits and authenticated AI quotas, publish a privacy policy, and check mobile/accessibility flows.

