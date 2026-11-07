# NEXORA — Cozy Study Zone

NEXORA is a full-stack study workspace for students. It brings study planning, learning materials, practice, and peer collaboration into one place. DIU CSE data is a starting point; NEXORA is independent and is not affiliated with Daffodil International University.

## What is included

- **Study workspace:** dashboard, courses and syllabus progress, routines, personal exams, study blocks, and a weekly plan built from saved work.
- **Study tools:** AI tutor, document Q&A, notes, flashcards with spaced review, MCQ practice, and a question bank.
- **Learning progress:** intentional study sessions, quiz outcomes, question history, topic mastery estimates, and engagement time.
- **Peer study:** authenticated direct messages, student discovery, friend chess, and lightweight online quiz/chess rooms.
- **Personalization:** Google sign-in, profile, dark/light theme, time-zone settings, and ambient options.
- **Google Drive backup:** separate opt-in access using the drive.file scope. Backups include study materials and progress; document uploads/text, messages, and login credentials are excluded.

## Run locally

1. Install dependencies with npm install.
2. Copy .env.example to .env and add the values for the services you enable.
3. Start the full-stack development server with npm run dev.
4. Open http://localhost:3000.

For AI, configure a server-side OpenRouter or Gemini key. For sign-in and account sync, configure the Supabase URL and publishable key, then run SUPABASE_ACCOUNT_SYNC.sql and the versioned SQL files in supabase/migrations in filename order. Google Drive also needs its server-only Supabase keys, OAuth client values, encryption key, and callback URI; see GOOGLE_DRIVE_BACKUP_SETUP.md.

## Hosting

NEXORA is a full-stack Node/Express application. A static-only host such as GitHub Pages cannot run the AI, Drive, and peer API routes. Deploy the server and frontend together to a Node-capable host, then configure production APP_URL, Supabase URLs/keys, Google OAuth origins and callback, and AI provider secrets as server environment values. Never commit .env or put server secrets in VITE_ variables.

## Data notes

Account progress syncs through an owner-protected Supabase row. A user-entered AI provider key and device-specific integration settings stay on that browser. Google Drive is an optional second copy for selected study sections. The learning tracker records study activity and practice events; it does not infer a student's emotions or mental-health state. Any future mood feature should be voluntary and student-controlled.

