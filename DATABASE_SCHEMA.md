# NEXORA — PostgreSQL Database Schema

This schema is designed for deployment in Supabase or standard PostgreSQL. It implements Row Level Security (RLS) to enforce data privacy between students.

```sql
-- 1. Profiles Table (linked to Supabase auth.users)
CREATE TABLE public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  student_id TEXT DEFAULT '',
  department TEXT DEFAULT 'Computer Science & Engineering',
  university TEXT DEFAULT 'Daffodil International University',
  batch TEXT DEFAULT '63rd Batch (CSE)',
  bio TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  theme TEXT DEFAULT 'dark',
  total_study_minutes INTEGER DEFAULT 0,
  study_streak_days INTEGER DEFAULT 0,
  best_quiz_score INTEGER DEFAULT 0,
  chess_rating INTEGER DEFAULT 1200,
  chess_wins INTEGER DEFAULT 0,
  typing_best_wpm INTEGER DEFAULT 0,
  memory_best_moves INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public profiles are viewable by authenticated users" ON public.profiles FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- 2. Courses & Syllabus Progress
CREATE TABLE public.user_courses (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  course_code TEXT NOT NULL,
  course_title TEXT NOT NULL,
  credits INTEGER DEFAULT 3,
  is_enrolled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE public.topic_progress (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  course_id UUID REFERENCES public.user_courses(id) ON DELETE CASCADE NOT NULL,
  topic_title TEXT NOT NULL,
  completed BOOLEAN DEFAULT FALSE,
  notes TEXT,
  last_reviewed TIMESTAMP WITH TIME ZONE
);

ALTER TABLE public.user_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topic_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own courses" ON public.user_courses FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage their own topics" ON public.topic_progress FOR ALL USING (auth.uid() = user_id);

-- 3. Study Sessions Table
CREATE TABLE public.study_sessions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  course_code TEXT,
  course_title TEXT,
  duration_minutes INTEGER NOT NULL,
  session_type TEXT NOT NULL, -- 'pomodoro', 'countdown', 'stopwatch'
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users view and insert their own sessions" ON public.study_sessions FOR ALL USING (auth.uid() = user_id);

-- 4. Conversations & Realtime Messages
CREATE TABLE public.conversations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  participant_one UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  participant_two UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  last_message TEXT,
  last_timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE public.messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE NOT NULL,
  sender_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  sender_name TEXT NOT NULL,
  content TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants can view conversations" ON public.conversations FOR SELECT
  USING (auth.uid() = participant_one OR auth.uid() = participant_two);

CREATE POLICY "Conversation members can read messages" ON public.messages FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_id AND (c.participant_one = auth.uid() OR c.participant_two = auth.uid())
  ));

CREATE POLICY "Authenticated users can insert messages" ON public.messages FOR INSERT
  WITH CHECK (auth.uid() = sender_id);

-- Enable Supabase Realtime for messages table
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;

-- 5. Per-account application data snapshot used to sync progress across devices
CREATE TABLE public.nexora_user_data (
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.nexora_user_data ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage only their own NEXORA data" ON public.nexora_user_data
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE ON public.nexora_user_data TO authenticated;
```
