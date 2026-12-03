import React, { useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, ExternalLink } from 'lucide-react';
import type { DocumentItem, StudySession, UserProfile } from '../../types';
import { storageService } from '../../services/storage';
import { learningIntelligence, buildDigitalTwin } from '../../services/learningIntelligence';
import { StudyWorkspace } from './StudyWorkspace';
import { StudyTimer } from '../home/StudyTimer';
import { StudyLocker } from './StudyLocker';
import { FocusGuardian } from '../home/FocusGuardian';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import { AcademicNavigatorPanel } from './AcademicNavigatorPanel';
import { AcademicRecoveryPanel } from './AcademicRecoveryPanel';
import { AcademicAchievementsPanel } from './AcademicAchievementsPanel';
import { MistakeAutopsyPanel } from './MistakeAutopsyPanel';
import { ResearchIntelligencePanel } from './ResearchIntelligencePanel';
import { VivaPractice } from './VivaPractice';

const features = [
  ['booknote','BookNote Reader'],['pomodoro','Pomodoro Timer'],['study-locker','Study Locker'],['focus-guardian','Focus Guardian'],
  ['knowledge-graph','Knowledge Graph'],['learning-twin','Digital Learning Twin'],['academic-navigator','Academic Navigator'],
  ['viva','AI Viva Partner'],['academic-achievements','Academic Achievements'],['research-intelligence','Research Intelligence'],
  ['mistake-dna','Mistake DNA & Autopsy'],['focus-room','Focus Room'],['academic-recovery','Academic Recovery']
] as const;
export type DedicatedFeatureId = typeof features[number][0];

interface Props { id: DedicatedFeatureId; profile: UserProfile; theme: 'dark'|'light'; onSignIn: () => void; onNavigateTab: (tab: string, sub?: string) => void; onSessionComplete: (session: StudySession) => void }
export const DedicatedFeaturePage: React.FC<Props> = ({ id, profile, theme, onSignIn, onNavigateTab, onSessionComplete }) => {
  const [directoryOpen, setDirectoryOpen] = useState(false); const navigate = (tab: string) => { setDirectoryOpen(false); onNavigateTab(tab); };
  const documents = useMemo(() => storageService.getDocuments().filter((item) => item.studentId === profile.id), [profile.id]);
  const notes = storageService.getNotes(); const cards = storageService.getFlashcards(); const attempts = storageService.getExams();
  const concepts = buildDigitalTwin({ mastery: learningIntelligence.getMastery(), events: learningIntelligence.getProfileLearningEvents().filter((event) => event.studentId === profile.id) });
  const mastery = learningIntelligence.getMastery(); const label = features.find(([key]) => key === id)?.[1] || 'NEXORA feature';
  const docList = documents as DocumentItem[];
  let panel: React.ReactNode;
  switch (id) {
    case 'booknote': panel = <StudyWorkspace profile={profile} theme={theme} onSignIn={onSignIn} initialTool="reader"/>; break;
    case 'focus-room': panel = <StudyWorkspace profile={profile} theme={theme} onSignIn={onSignIn} forceFocusMode/>; break;
    case 'pomodoro': panel = <StudyTimer ownerId={profile.id} onSessionComplete={onSessionComplete} activeCourseTitle="Independent Study" activeCourseCode="Independent"/>; break;
    case 'study-locker': panel = <StudyLocker ownerId={profile.id} documents={docList} onClose={() => navigate('study-workspace')} onSignIn={onSignIn}/>; break;
    case 'focus-guardian': panel = <FocusGuardian ownerId={profile.id} onStartFocusRoom={() => navigate('focus-room')}/>; break;
    case 'knowledge-graph': panel = <KnowledgeGraphPanel ownerId={profile.id} documents={docList} masteryTopics={mastery}/>; break;
    case 'learning-twin': panel = <section className="space-y-3 rounded-2xl border border-cyan-900/60 bg-slate-950/60 p-5"><h2 className="text-sm font-bold text-cyan-100">NALI Digital Learning Twin</h2><p className="text-xs text-slate-400">Only saved practice evidence contributes to these estimates. Timer and camera cues never count as mastery.</p>{concepts.map((item) => <article key={`${item.courseId}:${item.topicId}`} className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-xs text-white">{item.topicId}</strong><span className="text-xs text-cyan-200">{Math.round(item.probability*100)}% estimated mastery · {item.confidenceLabel} confidence</span></div><p className="mt-1 text-[11px] text-slate-400">{item.explanation}</p><p className="mt-1 text-[10px] text-slate-500">{item.correctCount||0} correct / {item.incorrectCount||0} incorrect · {item.evidenceReferences?.length||0} evidence references</p></article>)}{!concepts.length&&<p className="text-xs text-slate-400">Complete topic-tagged practice to establish a topic estimate.</p>}</section>; break;
    case 'academic-navigator': panel = <AcademicNavigatorPanel profile={profile} academic={storageService.getAcademicProfile(profile.id)} documents={docList} notes={notes} flashcards={cards} mastery={mastery} onNavigateTab={onNavigateTab}/>; break;
    case 'viva': panel = <VivaPractice profile={profile}/>; break;
    case 'academic-achievements': panel = <AcademicAchievementsPanel attempts={attempts}/>; break;
    case 'research-intelligence': panel = <ResearchIntelligencePanel profile={profile}/>; break;
    case 'mistake-dna': panel = <MistakeAutopsyPanel profile={profile}/>; break;
    case 'academic-recovery': panel = <AcademicRecoveryPanel profile={profile} concepts={concepts} attempts={attempts} cards={cards} documents={docList} onNavigateTab={onNavigateTab}/>; break;
    default: panel = null;
  }
  return <div className="mx-auto w-full max-w-[1500px] space-y-4 px-3 py-4 sm:px-6"><header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4"><div><p className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">NEXORA · Feature page</p><h1 className="mt-1 text-lg font-bold text-white">{label}</h1><p className="mt-1 text-xs text-slate-400">Dedicated page · saved under your current account</p></div><div className="flex gap-2"><button onClick={() => navigate('study-workspace')} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-200"><ArrowLeft size={14}/>Study Workspace</button><div className="relative"><button onClick={() => setDirectoryOpen((open) => !open)} aria-expanded={directoryOpen} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-3 py-2 text-xs font-bold text-slate-950">All feature pages <ChevronDown size={14}/></button>{directoryOpen&&<nav className="absolute right-0 top-12 z-[150] grid max-h-[70vh] w-64 gap-1 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-2 shadow-2xl" aria-label="NEXORA feature pages">{features.map(([key,title])=><button key={key} onClick={()=>navigate(key)} className={`rounded-lg px-3 py-2 text-left text-xs ${id===key?'bg-cyan-500/15 text-cyan-100':'text-slate-300 hover:bg-slate-800'}`}>{title}<ExternalLink size={11} className="float-right mt-0.5 opacity-60"/></button>)}</nav>}</div></div></header>{panel}</div>;
};
