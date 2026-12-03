import React, { useState, useEffect } from 'react';
import {
  FolderOpen,
  FileText,
  Layers,
  Award,
  Compass,
  MessageSquare,
  BarChart3,
  Calendar,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  Clock,
  ChevronRight,
  TrendingUp,
  Target,
  Download,
  Trash2,
  ExternalLink,
  Network
} from 'lucide-react';
import { storageService } from '../../services/storage';
import { UserProfile, DocumentItem, StudyNote, Flashcard, ExamAttempt, LearningRoadmap } from '../../types';
import { buildDigitalTwin, learningIntelligence } from '../../services/learningIntelligence';
import { evaluateBktBaseline } from '../../services/nali';
import { useProgressMetrics } from '../../services/useProgressMetrics';
import { FocusGuardian } from '../home/FocusGuardian';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import { AcademicNavigatorPanel } from './AcademicNavigatorPanel';
import { MistakeAutopsyPanel } from './MistakeAutopsyPanel';
import { AcademicRecoveryPanel } from './AcademicRecoveryPanel';
import { ResearchIntelligencePanel } from './ResearchIntelligencePanel';
import { AcademicAchievementsPanel } from './AcademicAchievementsPanel';

interface StudentWorkspaceProps {
  profile: UserProfile;
  timeZone?: string;
  onNavigateTab: (tab: string, sub?: string) => void;
  onOpenPdfReader?: (doc: DocumentItem) => void;
}

export const StudentWorkspace: React.FC<StudentWorkspaceProps> = ({
  profile,
  timeZone: selectedTimeZone,
  onNavigateTab,
  onOpenPdfReader
}) => {
  const [activeSection, setActiveSection] = useState<
    'documents' | 'notes' | 'flashcards' | 'exams' | 'roadmaps' | 'progress' | 'knowledge' | 'research'
  >('roadmaps');

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [exams, setExams] = useState<ExamAttempt[]>([]);
  const [studySessions, setStudySessions] = useState(() => storageService.getStudySessions());
  const [roadmap, setRoadmap] = useState<LearningRoadmap | null>(null);
  const [roadmapMessage, setRoadmapMessage] = useState('');
  const [weeklyAvailability, setWeeklyAvailability] = useState<number>(() => {
    const saved = Number(localStorage.getItem(`nexora_workspace_weekly_minutes_${profile.id}`));
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });
  const [isGeneratingRoadmap, setIsGeneratingRoadmap] = useState<boolean>(false);
  const [twinCorrection, setTwinCorrection] = useState<{ topic: string; target: string }>({ topic: '', target: '' });
  const [twinMessage, setTwinMessage] = useState('');
  const timeZone = selectedTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const progress = useProgressMetrics(profile.id, studySessions, timeZone);
  const studyStreakDays = progress.snapshot.metrics.currentStreak;
  const totalStudyMinutes = progress.snapshot.metrics.totalStudyMinutes;
  const bestExamScore = exams.reduce<number | null>((best, exam) => best === null ? exam.percentage : Math.max(best, exam.percentage), null);
  const twin = buildDigitalTwin({ mastery: learningIntelligence.getMastery(), events: learningIntelligence.getProfileLearningEvents().filter((event) => event.studentId === profile.id) });
  const twinModel = evaluateBktBaseline();
  const twinRecommendations = learningIntelligence.getRecommendations();

  useEffect(() => {
    const refresh = () => {
      setDocuments(storageService.getDocuments().filter((item) => profile.id === 'guest'
        ? (!item.studentId || item.studentId === 'guest')
        : item.studentId === profile.id));
      setNotes(storageService.getNotes());
      setFlashcards(storageService.getFlashcards());
      setExams(storageService.getExams());
      setStudySessions(storageService.getStudySessions());
      const saved = storageService.getRoadmap();
      setRoadmap(saved?.studentId === profile.id && saved.title === 'Your learning plan' ? saved : null);
    };
    refresh();
    const savedMinutes = Number(localStorage.getItem(`nexora_workspace_weekly_minutes_${profile.id}`));
    setWeeklyAvailability(Number.isFinite(savedMinutes) && savedMinutes >= 0 ? savedMinutes : 0);
    window.addEventListener('storage', refresh);
    window.addEventListener('nexora:learning-event', refresh);
    window.addEventListener('nexora:study-sessions-updated', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('nexora:learning-event', refresh);
      window.removeEventListener('nexora:study-sessions-updated', refresh);
    };
  }, [profile.id]);

  // Generate Adaptive Roadmap
  const handleGenerateRoadmap = async () => {
    setIsGeneratingRoadmap(true);
    try {
      const academicCourses = storageService.getAcademicProfile(profile.id)?.courses || [];
      const events = learningIntelligence.getEvents().filter((event) => event.studentId === profile.id);
      const weakTopics = Array.from(new Set(exams.flatMap((exam) => exam.weakTopics).filter(Boolean)));
      const dueCards = flashcards.filter((card) => card.nextReviewDate && Date.parse(card.nextReviewDate) <= Date.now());
      const hasEvidence = academicCourses.length > 0 || documents.length > 0 || notes.length > 0 || dueCards.length > 0 || weakTopics.length > 0 || events.length > 0;
      if (!hasEvidence) {
        setRoadmapMessage('There is not enough saved learning data yet. Choose courses, add a document, create notes or flashcards, or complete a practice session first.');
        return;
      }
      if (weeklyAvailability <= 0) {
        setRoadmapMessage('Set your weekly study availability before generating a schedule.');
        return;
      }
      const tasks = [
        ...weakTopics.map((topic) => `Practice a question about ${topic}`),
        ...dueCards.slice(0, 20).map((card) => `Review due flashcard: ${card.topic || card.subject}`),
        ...documents.slice(0, 20).map((document) => `Study uploaded document: ${document.name}`),
        ...notes.slice(0, 20).map((note) => `Review saved note: ${note.title}`)
      ];
      const uniqueTasks = Array.from(new Set(tasks));
      if (!uniqueTasks.length) {
        setRoadmapMessage('Your saved data does not yet contain actionable study tasks. Add a due flashcard, a learning document, a note, or assessment evidence.');
        return;
      }
      const priorCompleted = new Set(roadmap?.dailyPlan.filter((day) => day.completed).flatMap((day) => day.tasks) || []);
      const planTasks = uniqueTasks.slice(0, Math.max(1, Math.floor(weeklyAvailability / 20)));
      const dailyPlan = planTasks.map((task, index) => ({
        day: new Date(Date.now() + index * 86_400_000).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
        tasks: [task], estimatedMinutes: 20, completed: priorCompleted.has(task)
      }));
      roadmap?.dailyPlan.filter((day) => day.completed).forEach((day) => day.tasks.forEach((task) => {
        if (!dailyPlan.some((item) => item.tasks.includes(task))) dailyPlan.push({ ...day, tasks: [task], completed: true });
      }));
      const generated: LearningRoadmap = {
        id: `roadmap_${profile.id}_${Date.now()}`,
        studentId: profile.id,
        title: 'Your learning plan',
        subject: academicCourses.map((course) => course.name).join(', ') || 'Based on your saved learning activity',
        currentLevel: 'Based on recorded evidence',
        weeklyGoalHours: Math.round(weeklyAvailability / 60 * 10) / 10,
        dailyPlan,
        milestones: [],
        weakAreasTargeted: weakTopics,
        generatedAt: new Date().toISOString()
      };
      setRoadmap(generated);
      storageService.saveRoadmap(generated);
      setRoadmapMessage(`Created ${dailyPlan.length} tasks from your saved learning data. Estimates are planning suggestions, not measured study times.`);
    } catch (e) {
      console.error(e);
      setRoadmapMessage('Could not generate the plan. Please try again after your saved learning data loads.');
    } finally {
      setIsGeneratingRoadmap(false);
    }
  };

  const toggleTaskCompleted = (dayIdx: number, taskIdx: number) => {
    if (!roadmap) return;
    const updated = { ...roadmap };
    updated.dailyPlan[dayIdx].completed = !updated.dailyPlan[dayIdx].completed;
    setRoadmap(updated);
    storageService.saveRoadmap(updated);
  };

  return (
    <div className="space-y-6">
      
      {/* Top Hero Banner */}
      <div className="nexora-liquid-surface p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
              {profile.id === 'guest' ? 'Guest learning workspace' : 'Private learning workspace'}
            </span>
            {profile.studentId && <span className="text-xs text-slate-400 font-mono">· DIU ID: {profile.studentId}</span>}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            {profile.displayName}'s Learning Workspace
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            Personal academic hub containing your parsed documents, structured lecture notes, spaced-repetition flashcards, diagnostic exams, and adaptive learning roadmaps.
          </p>
          <a href="/study-workspace" onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onNavigateTab('study-workspace'); } }} className="group relative isolate mt-3 inline-flex items-center gap-2 overflow-hidden rounded-xl border border-cyan-400/25 bg-gradient-to-r from-cyan-500/15 to-indigo-500/15 px-4 py-2.5 text-xs font-bold text-slate-100 shadow-md shadow-cyan-950/20 transition duration-300 hover:-translate-y-0.5 hover:border-cyan-300/50 hover:from-cyan-400/25 hover:to-indigo-400/25 hover:shadow-lg hover:shadow-cyan-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300 motion-reduce:transition-none">
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-0 w-1/3 -translate-x-[150%] -skew-x-12 bg-white/15 blur-sm transition-transform duration-700 group-hover:translate-x-[450%] motion-reduce:transition-none" />
            <FolderOpen className="relative z-10 h-4 w-4 text-cyan-300 transition-transform duration-300 group-hover:scale-110 motion-reduce:transition-none" />
            <span className="relative z-10 text-slate-100">Open Multitasking Study Workspace</span>
            <ChevronRight className="relative z-10 h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none" />
          </a>
        </div>

        <button
          onClick={handleGenerateRoadmap}
          disabled={isGeneratingRoadmap}
          className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 transition-transform active:scale-95 cursor-pointer shadow-lg shadow-cyan-500/20 shrink-0"
        >
          {isGeneratingRoadmap ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>Re-Generate Adaptive Roadmap</span>
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <label className="text-xs text-slate-300">Study availability per week (minutes)
          <input type="number" min={0} max={10080} step={15} value={weeklyAvailability} onChange={(event) => {
            const minutes = Math.max(0, Math.min(10080, Number(event.target.value) || 0));
            setWeeklyAvailability(minutes);
            localStorage.setItem(`nexora_workspace_weekly_minutes_${profile.id}`, String(minutes));
          }} className="mt-1 block w-44 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        </label>
        <span className="text-[11px] text-slate-500">Used to limit the amount of suggested work; it is not measured study time.</span>
      </div>
      {roadmapMessage && <p role="status" className="rounded-xl border border-cyan-900/60 bg-cyan-950/20 px-4 py-3 text-xs text-cyan-200">{roadmapMessage}</p>}

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs font-semibold">
        {[
          { id: 'roadmaps', label: 'My Learning Roadmap', icon: Compass },
          { id: 'documents', label: `My Documents (${documents.length})`, icon: FolderOpen },
          { id: 'notes', label: `My Notes (${notes.length})`, icon: FileText },
          { id: 'flashcards', label: `My Flashcards (${flashcards.length})`, icon: Layers },
          { id: 'exams', label: `My Exams (${exams.length})`, icon: Award },
          { id: 'knowledge', label: 'Knowledge Graph', icon: Network },
          { id: 'research', label: 'Research Intelligence', icon: Sparkles },
          { id: 'progress', label: 'Learning Progress & Digital Twin', icon: BarChart3 }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSection(tab.id as any)}
              className={`px-4 py-2.5 rounded-xl inline-flex items-center gap-2 transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. My Learning Roadmap */}
      {activeSection === 'roadmaps' && (
        <div className="space-y-6">
          <AcademicNavigatorPanel profile={profile} academic={storageService.getAcademicProfile(profile.id)} documents={documents} notes={notes} flashcards={flashcards} mastery={learningIntelligence.getMastery()} onNavigateTab={onNavigateTab} />
          {roadmap ? (
            <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-6 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-white flex items-center gap-2">
                    <Compass className="w-5 h-5 text-cyan-400" />
                    <span>{roadmap.title}</span>
                  </h3>
                  <div className="text-xs text-slate-400 font-mono mt-0.5 flex items-center gap-2">
                    <span className="text-cyan-300 font-semibold">{roadmap.currentLevel}</span>
                    <span>·</span>
                    <span>Weekly Goal: {roadmap.weeklyGoalHours} Hours</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs font-mono font-bold">
                    Active Adaptive Plan
                  </span>
                </div>
              </div>

              {/* Milestones Progress Track */}
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-slate-400 font-bold">
                  Curriculum Milestones
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {roadmap.milestones.map((m) => (
                    <div
                      key={m.id}
                      className={`p-4 rounded-2xl border ${
                        m.status === 'completed'
                          ? 'bg-emerald-500/10 border-emerald-500/40'
                          : m.status === 'in-progress'
                          ? 'bg-cyan-500/10 border-cyan-500/40'
                          : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold mb-1">
                        <span className={m.status === 'completed' ? 'text-emerald-300' : 'text-white'}>
                          {m.title}
                        </span>
                        <span className="text-[10px] font-mono capitalize text-cyan-400">
                          {m.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {m.topics.map((t, idx) => (
                          <span key={idx} className="text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Daily Schedule Plan */}
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-slate-400 font-bold">
                  Daily Action Schedule & Practice
                </h4>
                <div className="space-y-2">
                  {roadmap.dailyPlan.map((d, dIdx) => (
                    <div
                      key={dIdx}
                      className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                        d.completed ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-slate-950/70 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={d.completed}
                          onChange={() => toggleTaskCompleted(dIdx, 0)}
                          className="w-4 h-4 accent-cyan-400 cursor-pointer"
                        />
                        <div>
                          <div className={`text-xs font-bold ${d.completed ? 'line-through text-slate-400' : 'text-white'}`}>
                            {d.day}: {d.tasks.join(' · ')}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            Estimated: {d.estimatedMinutes} minutes
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          const task = d.tasks.join(' ').toLowerCase();
                          const destination = task.includes('flashcard') ? 'flashcards' : task.includes('document') ? 'document' : task.includes('note') ? 'notes' : task.includes('practice a question') ? 'mcq' : 'tutor';
                          onNavigateTab('study', destination);
                        }}
                        className="px-3 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-cyan-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Start</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Targeted Weak Areas */}
              {roadmap.weakAreasTargeted.length > 0 && (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                      <Target className="w-4 h-4" />
                      <span>Diagnostic Weak Areas Currently Targeted:</span>
                    </div>
                    <div className="text-xs text-slate-300">
                      {roadmap.weakAreasTargeted.join(', ')}
                    </div>
                  </div>

                  <button
                    onClick={() => onNavigateTab('study', 'mcq')}
                    className="px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-bold cursor-pointer shrink-0"
                  >
                    Drill Mistakes
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="p-12 text-center rounded-3xl bg-slate-900/60 border border-slate-800 space-y-4">
              <Compass className="w-12 h-12 text-cyan-400 mx-auto" />
              <h3 className="text-lg font-bold text-white">No learning roadmap generated yet</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">Add real course or learning activity data and set your weekly availability. The plan uses saved documents, notes, due flashcards and assessment evidence only.</p>
              <button
                onClick={handleGenerateRoadmap}
                disabled={isGeneratingRoadmap}
                className="px-5 py-2.5 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 cursor-pointer"
              >
                {isGeneratingRoadmap ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>Build My Roadmap</span>
              </button>
            </div>
          )}
          {roadmap?.milestones.length === 0 && <p className="text-[11px] text-slate-500">No verified curriculum topics are available, so curriculum milestones are not shown.</p>}
        </div>
      )}

      {/* 2. My Documents */}
      {activeSection === 'documents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-cyan-500/40 transition-all shadow-md flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-10 h-10 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="overflow-hidden space-y-0.5">
                  <div className="text-sm font-bold text-white truncate">{doc.name}</div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {doc.pageCount || 1} pages · {(doc.size / 1024).toFixed(0)} KB · {new Date(doc.uploadedAt).toLocaleDateString()}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onOpenPdfReader && (
                  <button
                    onClick={() => onOpenPdfReader(doc)}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-cyan-300 text-xs font-semibold cursor-pointer"
                  >
                    Open PDF.js
                  </button>
                )}
                <button
                  onClick={() => onNavigateTab('study', 'document')}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  RAG Chat
                </button>
              </div>
            </div>
          ))}
          {!documents.length && <EmptyState title="No documents yet" detail="Upload a PDF, presentation, image or text document in Study AI to see it here." />}
        </div>
      )}

      {/* 3. My Notes */}
      {activeSection === 'notes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {notes.map((n) => (
            <div
              key={n.id}
              onClick={() => onNavigateTab('study', 'notes')}
              className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-cyan-500/40 transition-all shadow-md cursor-pointer space-y-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-cyan-300 font-mono">{n.subject}</span>
                <span className="text-[10px] text-slate-400 font-mono uppercase">{n.format}</span>
              </div>
              <h4 className="text-sm font-bold text-white">{n.title}</h4>
              <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                {n.content.slice(0, 140)}...
              </p>
            </div>
          ))}
          {!notes.length && <EmptyState title="No saved notes yet" detail="Generate and save a study note to build your notes library." />}
        </div>
      )}

      {/* 4. My Flashcards */}
      {activeSection === 'flashcards' && (
        <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="font-bold text-white text-sm">Flashcards Spaced Repetition Decks</h3>
            <button
              onClick={() => onNavigateTab('study', 'flashcards')}
              className="px-4 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Open Deck Studio
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {flashcards.slice(0, 6).map((c) => (
              <div key={c.id} className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5 text-xs">
                <div className="text-[10px] font-mono text-cyan-400 uppercase font-bold">{c.subject} · {c.status}</div>
                <div className="font-semibold text-white line-clamp-2">{c.front}</div>
              </div>
            ))}
            {!flashcards.length && <EmptyState title="No flashcards yet" detail="Create a deck from your study material to see cards and review status here." />}
          </div>
        </div>
      )}

      {/* 5. My Exams */}
      {activeSection === 'exams' && (
        <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="font-bold text-white text-sm">Diagnostic Exam History</h3>
            <button
              onClick={() => onNavigateTab('study', 'mcq')}
              className="px-4 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Take Exam
            </button>
          </div>
          <div className="space-y-2">
            {exams.map((ex) => (
              <div key={ex.id} className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-white">{ex.examTitle}</div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    Score: {ex.score}/{ex.totalQuestions} ({ex.percentage}%) · Time: {Math.round(ex.timeSpentSeconds / 60)} mins
                  </div>
                </div>
                <div className={`text-base font-black font-mono ${ex.percentage >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {ex.percentage}%
                </div>
              </div>
            ))}
            {!exams.length && <EmptyState title="No examination attempts yet" detail="Completed practice attempts will appear here. Official exams are not fabricated." />}
          </div>
          <MistakeAutopsyPanel profile={profile} />
        </div>
      )}

      {/* 6. Learning Progress */}
      {activeSection === 'progress' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-5">
          <h3 className="text-base font-bold text-white">Student Academic Analytics</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono">
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-center">
              <div className="text-2xl font-black text-cyan-400">{totalStudyMinutes}m</div>
              <div className="text-slate-400 text-[10px] mt-1">Study Time</div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-center">
              <div className="text-2xl font-black text-amber-400">{studyStreakDays} Days</div>
              <div className="text-slate-400 text-[10px] mt-1">Active Streak</div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-center">
              <div className="text-2xl font-black text-emerald-400">{bestExamScore === null ? '—' : `${bestExamScore}%`}</div>
              <div className="text-slate-400 text-[10px] mt-1">Best Exam Score</div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-center">
              <div className="text-2xl font-black text-indigo-400">{documents.length}</div>
              <div className="text-slate-400 text-[10px] mt-1">Parsed Documents</div>
            </div>
          </div>
          <section className="space-y-4 rounded-2xl border border-cyan-900/60 bg-slate-950/50 p-4 sm:p-5">
            <header><h4 className="text-sm font-bold text-cyan-200">NALI Digital Learning Twin</h4><p className="mt-1 text-[11px] text-slate-400">Per-topic estimates use verified practice evidence. Reading, tutor questions, timers, and webcam signals do not count as mastery.</p></header>
            <div className="grid gap-2 sm:grid-cols-3">{[
              ['Unseen', twin.filter((item) => item.state === 'unseen').length],
              ['Weak evidence', twin.filter((item) => item.state === 'weak-evidence').length],
              ['Demonstrated', twin.filter((item) => item.state === 'demonstrated').length]
            ].map(([label, count]) => <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xl font-black text-white">{count}</div><div className="text-[10px] text-slate-400">{label}</div></div>)}</div>
            <div className="space-y-2">{twin.map((item) => <article key={`${item.courseId || 'course'}:${item.topicId}`} className="rounded-xl border border-slate-800 bg-slate-900/75 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-xs text-white">{item.topicId}</strong><span className="ml-2 text-[10px] text-slate-500">{item.courseId ? `Course ${item.courseId}` : 'Unassigned course'} · {item.state} · {item.confidenceLabel} confidence</span></div><span className="text-xs font-bold text-cyan-200">{Math.round(item.probability * 100)}% estimated mastery</span></div><p className="mt-1 text-[11px] text-slate-400">{item.explanation}</p><p className="mt-1 text-[10px] text-slate-500">{item.correctCount ?? 0} correct / {item.incorrectCount ?? 0} incorrect · {item.evidenceReferences?.length || 0} evidence refs · Last assessed {item.lastEvidenceAt ? new Date(item.lastEvidenceAt).toLocaleDateString() : 'unknown'}{item.nextReviewAt ? ` · Suggested review ${new Date(item.nextReviewAt).toLocaleDateString()}` : ''}</p>{item.recentResults.length > 0 && <p className="mt-1 text-[10px] text-slate-500">Recent results: {item.recentResults.map((result) => `${result.correct ? 'correct' : 'incorrect'} (${result.module})`).join(' · ')}</p>}{item.forgotten && <span className="mt-2 inline-flex rounded-md bg-amber-950/50 px-2 py-1 text-[10px] text-amber-200">Stale evidence · reassess this topic</span>}{item.mappingCorrection && <span className="mt-2 block text-[10px] text-emerald-300">Mapping corrected: {item.mappingCorrection}</span>}</article>)}{!twin.length && <EmptyState title="Your Twin is warming up" detail="Complete topic-tagged practice in Exam Arena or Flashcards to establish a topic-specific estimate. One lucky answer will remain weak evidence." />}</div>
            {twin.length > 0 && <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); try { const mapped = learningIntelligence.correctMasteryMapping({ studentId: profile.id, fromTopicId: twinCorrection.topic, toTopicId: twinCorrection.target }); setTwinMessage(`Moved ${mapped.evidenceCount} observations to ${mapped.topicId}; the original events retain correction metadata.`); setTwinCorrection({ topic: '', target: '' }); } catch (cause) { setTwinMessage(cause instanceof Error ? cause.message : 'Could not correct the topic mapping.'); } }}><select aria-label="Incorrect topic mapping" value={twinCorrection.topic} onChange={(event) => setTwinCorrection((current) => ({ ...current, topic: event.target.value }))} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"><option value="">Correct a wrong topic mapping…</option>{twin.map((item) => <option key={`${item.courseId}:${item.topicId}`} value={item.topicId}>{item.topicId}</option>)}</select><input aria-label="Correct topic name" value={twinCorrection.target} onChange={(event) => setTwinCorrection((current) => ({ ...current, target: event.target.value }))} placeholder="Correct topic name" maxLength={160} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/><button disabled={!twinCorrection.topic || !twinCorrection.target.trim()} className="rounded-lg bg-indigo-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-40">Remap evidence</button></form>}
            {twinMessage && <p role="status" className="text-[11px] text-cyan-200">{twinMessage}</p>}
            <div className="rounded-xl border border-indigo-900/60 bg-indigo-950/20 p-3"><p className="text-[11px] font-semibold text-indigo-200">NALI practice recommendations</p>{twinRecommendations.slice(0, 5).map((item) => <p key={item.conceptId} className="mt-1 text-[10px] text-slate-300">{item.conceptId}: {item.reason} · {Math.round(item.mastery * 100)}% mastery, {Math.round(item.confidence * 100)}% confidence</p>)}{!twinRecommendations.length && <p className="mt-1 text-[10px] text-slate-500">Recommendations appear after practice evidence is recorded.</p>}</div>
            <details className="rounded-xl border border-slate-800 bg-slate-900/60 p-3"><summary className="cursor-pointer text-[11px] font-semibold text-slate-300">Model assumptions and calibration status</summary><p className="mt-2 text-[10px] text-slate-400">{twinModel.model}. {twinModel.note}</p><ul className="mt-2 list-inside list-disc space-y-1 text-[10px] text-slate-500">{twinModel.assumptions.map((item) => <li key={item}>{item}</li>)}</ul></details>
          </section>
          <AcademicRecoveryPanel profile={profile} concepts={twin} attempts={exams} cards={flashcards} documents={documents} onNavigateTab={onNavigateTab}/>
          <AcademicAchievementsPanel attempts={exams}/>
          <FocusGuardian key={profile.id} ownerId={profile.id} onStartFocusRoom={() => onNavigateTab('focus-room')}/>
        </div>
      )}

      {activeSection === 'knowledge' && <KnowledgeGraphPanel ownerId={profile.id} documents={documents} masteryTopics={learningIntelligence.getMastery()} />}
      {activeSection === 'research' && <ResearchIntelligencePanel profile={profile}/>}

    </div>
  );
};

const EmptyState: React.FC<{ title: string; detail: string }> = ({ title, detail }) => (
  <div className="col-span-full rounded-2xl border border-dashed border-slate-700 bg-slate-950/40 p-8 text-center">
    <p className="text-sm font-semibold text-slate-200">{title}</p>
    <p className="mt-1 text-xs text-slate-400">{detail}</p>
  </div>
);
