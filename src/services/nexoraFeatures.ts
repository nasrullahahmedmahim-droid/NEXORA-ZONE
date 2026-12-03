import { BookOpen, BrainCircuit, Gamepad2, GraduationCap, ShieldCheck, Users, type LucideIcon } from 'lucide-react';

export type NexoraFeature = { tab: string; name: string; description: string };
export type NexoraFeatureGroup = { title: string; icon: LucideIcon; features: NexoraFeature[] };

// Shared public catalog. Keep route IDs and descriptions aligned with existing NEXORA pages.
export const NEXORA_FEATURE_GROUPS: NexoraFeatureGroup[] = [
  { title: 'Plan and track learning', icon: GraduationCap, features: [
    { tab: 'home', name: 'Student dashboard', description: 'Today’s tasks, study timer, course progress, weekly activity and learning recommendations.' },
    { tab: 'routine', name: 'Routine planner', description: 'Build and review a personal class and study schedule.' },
    { tab: 'academic-navigator', name: 'Academic Navigator', description: 'Turn courses, notes, flashcards and saved learning evidence into suggested next steps.' },
    { tab: 'academic-recovery', name: 'Academic Recovery', description: 'Review overdue topics and create a practical recovery plan.' },
    { tab: 'academic-achievements', name: 'Academic achievements', description: 'View badges and progress signals derived from available practice records.' },
    { tab: 'focus-guardian', name: 'Focus Guardian', description: 'Optional, camera-free study activity summaries and self-reported focus sessions.' },
    { tab: 'pomodoro', name: 'Pomodoro timer', description: 'Run timed study and break sessions with completion cues.' },
  ]},
  { title: 'Study, read and create', icon: BookOpen, features: [
    { tab: 'study', name: 'Study AI', description: 'Ask academic questions, generate notes, make flashcards, practise MCQs and work with study materials.' },
    { tab: 'booknote', name: 'BookNote Reader', description: 'Open supported study documents and keep notes alongside the reading workspace.' },
    { tab: 'study-locker', name: 'Study Locker', description: 'Set a voluntary study goal and duration, then open selected study tools in the workspace.' },
    { tab: 'focus-room', name: 'Focus Room', description: 'Use a timer, ambient audio, uploaded materials and movable study-tool windows.' },
    { tab: 'knowledge-graph', name: 'Knowledge Graph', description: 'Explore concept relationships from available study and practice evidence.' },
    { tab: 'learning-twin', name: 'Digital Learning Twin', description: 'Review evidence-based topic estimates and confidence indicators.' },
    { tab: 'meet', name: 'Smart Board', description: 'Draw and explain ideas on a collaborative digital board.' },
    { tab: 'research-intelligence', name: 'Research Intelligence', description: 'Search and save academic paper metadata and export collected references.' },
  ]},
  { title: 'Practise and build', icon: BrainCircuit, features: [
    { tab: 'viva', name: 'AI Viva Partner', description: 'Practise oral or typed answers with follow-up questions and feedback.' },
    { tab: 'mistake-dna', name: 'Mistake DNA', description: 'Review MCQ mistakes and inspect likely knowledge gaps.' },
    { tab: 'qbank', name: 'Question Bank', description: 'Browse available DIU question-bank records and practice material.' },
    { tab: 'coding-lab', name: 'Coding Lab', description: 'Write and run supported code in the browser-based coding environment.' },
    { tab: 'calculator', name: 'Scientific calculator', description: 'Use the interactive ClassWiz-style calculator.' },
  ]},
  { title: 'Learn with others', icon: Users, features: [
    { tab: 'classroom', name: 'Live Classroom', description: 'Create or join online classes with available classroom tools.' },
    { tab: 'meet', name: 'Smart Board / Meet', description: 'Open the collaborative meeting and board experience.' },
    { tab: 'messages', name: 'Messages', description: 'Chat with available NEXORA student contacts.' },
    { tab: 'profile', name: 'Student profile', description: 'Manage your profile and view the student directory.' },
  ]},
  { title: 'Play and explore', icon: Gamepad2, features: [
    { tab: 'games', name: 'Learning games', description: 'Play chess, quiz battles, memory matching and typing-speed challenges.' },
    { tab: 'about', name: 'About NEXORA', description: 'Read the project overview and replay the introduction.' },
  ]},
  { title: 'Privacy and account', icon: ShieldCheck, features: [
    { tab: 'profile', name: 'Account and preferences', description: 'Sign in, edit profile preferences and configure available account options.' },
    { tab: 'study-locker', name: 'Optional focus signals', description: 'Face and microphone tracking are optional; they remain off until enabled and are processed locally.' },
  ]},
];
