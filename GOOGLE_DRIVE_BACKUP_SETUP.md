# Google Drive study backup setup

NEXORA asks for Google Drive permission separately from Google sign-in. It requests the `drive.file` scope, which lets it create and update the backup files it owns without browsing the student's other Drive files. The server keeps an encrypted refresh token in Supabase so automatic backups can run after the student returns to the app.

## Google Cloud

1. In the Google Cloud project used for NEXORA, enable the **Google Drive API**.
2. Open **Google Auth Platform** and configure the consent screen with the NEXORA name, support email, and privacy policy URL. Add the `.../auth/drive.file` scope. While the app is in testing, add student Google accounts as test users.
3. Create or reuse a **Web application** OAuth client. Keep the existing Supabase Auth callback URI and add this authorized redirect URI:

   ```text
   https://your-nexora-domain.example/api/drive/oauth/callback
   ```

   For local development, add `http://localhost:3000/api/drive/oauth/callback` too. The URI must match `APP_URL` exactly, including scheme and port.

## Supabase

Run [supabase/migrations/20261107_drive_backup.sql](supabase/migrations/20261107_drive_backup.sql) in the Supabase SQL editor. The server needs the Supabase service role key to write the encrypted Drive credential and backup file references. Keep that key only in the server environment; never add it to a `VITE_` variable.

## Server environment

Set these values in the deployment environment (or local `.env`):

```text
APP_URL=https://your-nexora-domain.example
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-public-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
GOOGLE_DRIVE_CLIENT_ID=your-web-oauth-client-id
GOOGLE_DRIVE_CLIENT_SECRET=your-web-oauth-client-secret
DRIVE_TOKEN_ENCRYPTION_KEY=64-hex-characters
```

Generate the encryption key once with Node.js:

```text
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Keep the same encryption key across deployments and backups of the server configuration. If it is lost, stored Drive tokens cannot be decrypted and students must reconnect Drive. Do not commit `.env` or share either secret key.

## What students get

After signing in, open **Settings → Google Drive study backup → Connect Google Drive**. NEXORA creates:

```text
My Drive/
└── NEXORA/
    └── Study Backups/
        ├── Flashcards/latest.json
        ├── Notes/latest.json
        ├── Learning Progress/latest.json
        ├── Question Bank/latest.json
        └── Document Library/latest.json
```

Backups run automatically after study data changes and can be started manually from Settings. The server compares section hashes and uploads only changed sections. Restore replaces the matching study data for the signed-in account in the current browser. Document Library restores names and metadata only; original uploads and extracted text are not backed up, so students must upload the source files again to use them. Messages, AI chat history, profile sign-in data, and credentials are intentionally excluded.

Google may require OAuth app verification before general public use of Drive scopes. Test-user mode is suitable only for the configured test accounts.
