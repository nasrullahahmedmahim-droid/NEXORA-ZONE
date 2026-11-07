import React from 'react';
import { StudySession, Flashcard, Course } from '../../types';
import { Clock, Layers, Sparkles, BookOpen, ChevronRight, CheckCircle2 } from 'lucide-react';

interface TodayLearningProps {
  sessions: StudySession[];
  flashcards: Flashcard[];
  courses: Course[];
  onNavigateToStudy: (mode?: string) => void;
  onNavigateToGames: (gameId?: string) => void;
}

export const TodayLearning: React.FC<TodayLearningProps> = ({
  sessions,
  flashcards,
  courses,
  onNavigateToStudy,
  onNavigateToGames
}) => {
  // Calculate today's study minutes
  const todayStr = new Date().toDateString();
  const todaySessions = sessions.filter(
    (s) => new Date(s.timestamp).toDateString() === todayStr
  );
  const todayMinutes = todaySessions.reduce((acc, s) => acc + s.durationMinutes, 0);

  // Due flashcards count
  const dueFlashcards = flashcards.filter((f) => f.status !== 'mastered');

  // Suggested next topic from enrolled incomplete topics
  const nextSuggestedTopic = courses
    .filter((c) => c.isEnrolled)
    .flatMap((c) =>
      c.chapters.flatMap((ch) =>
        ch.topics
          .filter((t) => !t.completed)
          .map((t) => ({ course: c.code, topic: t.title }))
      )
    )[0];

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h3 className="font-bold text-slate-100 text-base">Today's Academic Flow</h3>
          <p className="text-xs text-slate-400">Scheduled tasks, active focus blocks, and due revisions</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
        
        {/* Card 1: Today's Focus Block Progress */}
        <div className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Today's Focus</span>
            <Clock className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {todayMinutes} <span className="text-sm font-normal text-slate-400">minutes</span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {todaySessions.length > 0
                ? `${todaySessions.length} recorded session${todaySessions.length > 1 ? 's' : ''}`
                : 'No focus sessions logged yet today'}
            </p>
          </div>
          <button
            onClick={() => onNavigateToStudy('tutor')}
            className="text-xs text-cyan-400 hover:text-cyan-300 font-medium flex items-center gap-1 cursor-pointer"
          >
            <span>Launch AI Tutor</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 2: Due Flashcards Review */}
        <div className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Spaced Repetition</span>
            <Layers className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {dueFlashcards.length} <span className="text-sm font-normal text-slate-400">due</span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {flashcards.length - dueFlashcards.length} cards mastered in deck
            </p>
          </div>
          <button
            onClick={() => onNavigateToStudy('flashcards')}
            className="text-xs text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 cursor-pointer"
          >
            <span>Practice Deck</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 3: Suggested Next Learning Activity */}
        <div className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Recommended Next Step</span>
            <Sparkles className="w-4 h-4 text-amber-400" />
          </div>
          <div className="my-3">
            {nextSuggestedTopic ? (
              <>
                <div className="text-xs font-mono text-cyan-300 font-semibold">{nextSuggestedTopic.course}</div>
                <div className="text-sm font-semibold text-slate-100 line-clamp-1 mt-0.5">
                  {nextSuggestedTopic.topic}
                </div>
              </>
            ) : (
              <div className="text-xs text-emerald-400 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>All active curriculum topics marked done!</span>
              </div>
            )}
          </div>
          <button
            onClick={() => onNavigateToGames('quiz-battle')}
            className="text-xs text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1 cursor-pointer"
          >
            <span>Play Quiz Battle</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

      </div>
    </div>
  );
};
