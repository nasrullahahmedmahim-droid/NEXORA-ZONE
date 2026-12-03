import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList } from 'lucide-react';
import type { UserProfile } from '../../types';
import { storageService } from '../../services/storage';
import { MISTAKE_CATEGORIES, buildMistakeAutopsy, readMistakeCorrections, saveMistakeCorrection, type MistakeCategory } from '../../services/mistakeDna';

const labels: Record<MistakeCategory, string> = {
  conceptual_misunderstanding: 'Conceptual misunderstanding', logical_reasoning: 'Logical reasoning', formula_misuse: 'Formula misuse',
  calculation: 'Calculation', incomplete_answer: 'Incomplete answer', misread_question: 'Misread question', not_enough_evidence: 'Not enough evidence'
};

export const MistakeAutopsyPanel: React.FC<{ profile: UserProfile }> = ({ profile }) => {
  const [attempts, setAttempts] = useState(() => storageService.getExams());
  const [corrections, setCorrections] = useState(() => readMistakeCorrections(profile.id));
  useEffect(() => {
    const refresh = () => { setAttempts(storageService.getExams()); setCorrections(readMistakeCorrections(profile.id)); };
    window.addEventListener('nexora:mistake-dna-updated', refresh);
    window.addEventListener('nexora:learning-event', refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener('nexora:mistake-dna-updated', refresh); window.removeEventListener('nexora:learning-event', refresh); window.removeEventListener('storage', refresh); };
  }, [profile.id]);
  const report = useMemo(() => buildMistakeAutopsy(attempts), [attempts]);
  if (!report.records.length) return <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6"><ClipboardList className="mb-3 text-cyan-300"/><h3 className="font-semibold text-white">Mistake DNA & Study Autopsy</h3><p className="mt-2 text-sm text-slate-400">Complete an Exam Arena practice attempt with incorrect answers to see evidence backed suggestions here.</p></section>;
  return <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-6">
    <header><h3 className="flex items-center gap-2 font-semibold text-white"><AlertTriangle size={17} className="text-amber-300"/>Mistake DNA & Study Autopsy</h3><p className="mt-1 text-xs text-slate-400">Rule based review suggestions from saved attempts. Original answers stay unchanged; classifications are editable and are not diagnoses.</p></header>
    <div className="grid gap-3 lg:grid-cols-2">{report.patterns.map((pattern) => <article key={pattern.topic} className="rounded-xl border border-slate-800 bg-slate-950/50 p-3">
      <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-medium text-slate-100">{pattern.topic}</p><p className="text-[10px] text-slate-500">{pattern.confidence} · {pattern.count} supporting {pattern.count === 1 ? 'answer' : 'answers'}</p></div><span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">{pattern.count}</span></div>
      <ul className="mt-3 space-y-3">{pattern.evidence.map((item) => <li key={item.id} className="border-t border-slate-800 pt-3"><p className="text-xs text-slate-200">{item.question}</p><p className="mt-1 text-[10px] text-rose-200">Your answer: {item.submittedAnswer}</p><p className="text-[10px] text-emerald-200">Expected: {item.expectedAnswer}</p><p className="mt-1 text-[9px] text-slate-500">Attempt {item.sourceAttemptId} · suggested classification confidence {Math.round(item.confidence * 100)}%</p>
        <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400">Correct category<select value={corrections[item.id] || item.category} onChange={(event) => saveMistakeCorrection(profile.id, item.id, event.target.value as MistakeCategory)} className="max-w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-white">{MISTAKE_CATEGORIES.map((category) => <option key={category} value={category}>{labels[category]}</option>)}</select></label>
        {item.resolved && <span className="mt-2 inline-flex items-center gap-1 text-[10px] text-emerald-300"><CheckCircle2 size={12}/>Resolved</span>}</li>)}</ul>
    </article>)}</div>
    <p className="text-[10px] text-slate-500">No recurring misconception is claimed from one answer. Patterns currently group evidence by saved topic; AI classification and spoken answer transcription are not enabled in this review panel.</p>
  </section>;
};
