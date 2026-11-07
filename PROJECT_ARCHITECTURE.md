# NEXORA — Project Architecture

## Directory Structure

```
├── /
│   ├── .env.example              # Template for environment configuration
│   ├── index.html                # App shell with Plus Jakarta Sans & JetBrains Mono typography
│   ├── metadata.json             # AI Studio metadata & server capabilities
│   ├── package.json              # Full-stack scripts, runtime & dev dependencies
│   ├── server.ts                 # Express full-stack backend + Vite dev middleware + Gemini endpoints
│   ├── tsconfig.json             # TypeScript configuration
│   ├── vite.config.ts            # Vite configuration with Tailwind CSS v4 plugin
│   │
│   ├── src/
│   │   ├── main.tsx              # React 19 root entry
│   │   ├── App.tsx               # Master router, tab controller, and modals
│   │   ├── index.css             # Tailwind v4 directives & custom dark variant
│   │   │
│   │   ├── assets/images/        # High-fidelity visual assets (generated via generate_image)
│   │   │   ├── hero_nexora_digital_lab_*.jpg
│   │   │   ├── avatar_student_diu_*.jpg
│   │   │   ├── game_chess_tactics_*.jpg
│   │   │   └── game_quiz_arena_*.jpg
│   │   │
│   │   ├── components/
│   │   │   ├── branding/
│   │   │   │   ├── NexoraLogo.tsx        # Reusable geometric prism logo & wordmark
│   │   │   │   └── OpeningIntro.tsx      # Atmospheric opening sequence (per Section 3)
│   │   │   ├── layout/
│   │   │   │   ├── Navbar.tsx            # Strict 3-zone header contract (§2)
│   │   │   │   └── Footer.tsx            # Clean unobtrusive footer
│   │   │   ├── modals/
│   │   │   │   ├── AuthModal.tsx         # Google-only authentication modal & guide
│   │   │   │   └── CurriculumImportModal.tsx # Custom course & JSON outline importer
│   │   │   ├── home/
│   │   │   │   ├── StudyTimer.tsx        # Pomodoro & countdown timer with audio chime
│   │   │   │   ├── SyllabusTracker.tsx   # Visual DIU CSE curriculum tracker
│   │   │   │   ├── TodayLearning.tsx     # Scheduled tasks & next recommended activity
│   │   │   │   └── ProgressOverview.tsx  # Weekly study volume charts & streak stats
│   │   │   ├── study/
│   │   │   │   ├── AiTutor.tsx           # Multi-mode CSE tutor (Gemini 3.8 Flash)
│   │   │   │   ├── NotesGenerator.tsx    # Academic notes synthesizer & markdown editor
│   │   │   │   ├── FlashcardsDeck.tsx    # Spaced repetition 3D flip card practice
│   │   │   │   ├── McqPractice.tsx       # Timed/untimed diagnostic MCQ arena
│   │   │   │   └── DocumentWorkspace.tsx # Document text extraction & summary
│   │   │   ├── games/
│   │   │   │   ├── GamesLanding.tsx      # Arcade cards overview
│   │   │   │   ├── ChessGame.tsx         # Legal chess.js rules + Minimax tactical AI
│   │   │   │   ├── QuizBattleGame.tsx    # 1v1 battle arena with live timers & scores
│   │   │   │   ├── MemoryMatchGame.tsx   # CS pattern pairing game
│   │   │   │   └── TypingSpeedGame.tsx   # WPM code typing speed benchmark
│   │   │   ├── messages/
│   │   │   │   └── MessagesView.tsx      # Supabase Realtime conversation channel
│   │   │   ├── profile/
│   │   │   │   └── ProfileView.tsx       # DIU student profile & verified records
│   │   │   └── about/
│   │   │       └── AboutView.tsx         # Mission, vision, and intro replay
│   │   │
│   │   ├── data/
│   │   │   ├── diuCurriculum.ts          # Curated DIU CSE syllabus models
│   │   │   ├── quizQuestions.ts          # Verified academic CSE question bank
│   │   │   └── typingPassages.ts         # Authentic CS passages and C code
│   │   │
│   │   ├── services/
│   │   │   ├── api.ts                    # Client-side proxy requests to Express /api/*
│   │   │   ├── chessEngine.ts            # Minimax alpha-beta tactical evaluator
│   │   │   ├── storage.ts                # Local persistence & session management
│   │   │   └── supabase.ts               # Supabase Realtime channel subscription
│   │   │
│   │   └── types/
│   │       └── index.ts                  # Shared TypeScript interfaces
```
