import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';
import { Bot, Braces, Check, Clock3, Copy, Download, FilePlus2, FlaskConical, Maximize2, Play, RotateCcw, Save, Square, Trash2, X, Terminal, BookOpen, ListChecks, History } from 'lucide-react';
import { apiService } from '../../services/api';
import { codingExecutionService, normalizeProgramOutput } from '../../services/codingExecution';
import type { CodingExecutionStatus, CodingLanguage, CodingProject, CodingResult, CodingSubmission, CodingTestCase } from '../../services/codingExecution';
import { codingLabService, codingPracticeProblems, codingStarterCode } from '../../services/codingLab';
import { MaterialSavePanel } from '../study/MaterialSavePanel';
import { StudyNoteRenderer } from '../study/StudyNoteRenderer';
import type { ClassroomCodeState } from '../../services/classroom';
import { learningIntelligence } from '../../services/learningIntelligence';

type Props = {
  userId: string;
  displayName?: string;
  compactWorkspace?: boolean;
  classroomState?: ClassroomCodeState;
  classroomEditable?: boolean;
  classroomSettingsEditable?: boolean;
  classroomId?: string;
  onClassroomChange?: (state: ClassroomCodeState) => void;
};
type TestResult = { id: string; name: string; passed: boolean; actual: string; expected: string; status: string };
const aiActions = [['explain', 'Explain Code'], ['debug', 'Debug'], ['optimize', 'Optimize'], ['teach', 'Teach'], ['tests', 'Generate tests'], ['complexity', 'Complexity'], ['hints', 'Hints']] as const;
const freshProject = (language: CodingLanguage, userId: string) => codingLabService.createProject(language, userId, 'Untitled program', codingStarterCode[language]);
const labels: Record<CodingExecutionStatus, string> = { INITIALIZING: 'Preparing runtime', READY: 'Ready', COMPILING: 'Compiling', RUNNING: 'Running', WAITING_FOR_INPUT: 'Waiting for input', COMPLETED: 'Completed', COMPILE_ERROR: 'Compile error', RUNTIME_ERROR: 'Runtime error', TIMEOUT: 'Timed out', MEMORY_LIMIT: 'Memory limit', CANCELLED: 'Stopped', UNAVAILABLE: 'Unavailable' };
function diagnosticLineNumber(value: string, source: string) {
  const lineCount = Math.max(1, source.split(/\r\n|\r|\n/).length);
  const candidates = [
    ...Array.from(value.matchAll(/\bline\s+(\d+)\b/gi), (match) => match[1]),
    ...Array.from(value.matchAll(/(?:^|\s|["'(])(?:[^\s"'():]+)?\.(?:c|cc|cpp|cxx|h|hpp|py):?(\d+)(?::\d+)?\b/gim), (match) => match[1]),
  ];
  return candidates.find((candidate) => Number(candidate) >= 1 && Number(candidate) <= lineCount) || '';
}

export const CodingLab: React.FC<Props> = ({ userId, displayName, classroomState, classroomEditable = true, classroomSettingsEditable = false, classroomId, compactWorkspace = false, onClassroomChange }) => {
  const [project, setProject] = useState<CodingProject>(() => classroomState
    ? { ...freshProject(classroomState.language, userId), source_code: classroomState.source, stdin: classroomState.stdin }
    : freshProject('python', userId));
  const classroomStateRef = useRef(classroomState);
  const [projects, setProjects] = useState<CodingProject[]>([]);
  const [submissions, setSubmissions] = useState<CodingSubmission[]>([]);
  const [status, setStatus] = useState<CodingExecutionStatus>('READY');
  const [statusMessage, setStatusMessage] = useState('Choose a language and run a program in your browser.');
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<CodingResult | null>(null);
  const [stdout, setStdout] = useState('');
  const [stderr, setStderr] = useState('');
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [testName, setTestName] = useState('Test case');
  const [testExpected, setTestExpected] = useState('');
  const [saving, setSaving] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const runLock = useRef(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [panel, setPanel] = useState<'input' | 'output' | 'practice' | 'tests' | 'history' | 'ai'>('output');
  const [practiceId, setPracticeId] = useState(codingPracticeProblems[0].id);
  const [aiAction, setAiAction] = useState<(typeof aiActions)[number][0]>('explain');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(classroomState ? classroomState.ai_enabled === true : true);
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const [copied, setCopied] = useState(false);
  const [studioOptionsOpen, setStudioOptionsOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const language = project.language;
  const guest = userId === 'guest';
  const practice = useMemo(() => codingPracticeProblems.find((item) => item.id === practiceId) || codingPracticeProblems[0], [practiceId]);
  const languageExtension = useMemo(() => language === 'python' ? python() : cpp(), [language]);
  const output = [stdout, stderr ? `\n[stderr]\n${stderr}` : '', result?.diagnostics ? `\n[diagnostics]\n${result.diagnostics}` : ''].filter(Boolean).join('');
  const errorLine = result?.status && result.status !== 'COMPLETED' ? diagnosticLineNumber(`${result.diagnostics || ''}\n${stderr}`, project.source_code) : '';
  const refresh = useCallback(async (projectId: string | null = project.id) => {
    try {
      const [saved, history] = await Promise.all([codingLabService.listProjects(userId), codingLabService.listSubmissions(userId, projectId)]);
      setProjects(saved); setSubmissions(history);
    } catch (cause: any) { setError(cause?.message || 'Could not load Coding Lab data.'); }
  }, [userId, project.id]);

  useEffect(() => {
    let active = true;
    setProject(freshProject('python', userId)); setProjects([]); setSubmissions([]); setError('');
    Promise.all([codingLabService.listProjects(userId), codingLabService.listSubmissions(userId, null)]).then(([saved, history]) => {
      if (active) { setProjects(saved); setSubmissions(history); }
    }).catch((cause: any) => { if (active) setError(cause?.message || 'Could not load Coding Lab data.'); });
    return () => { active = false; codingExecutionService.dispose(); };
  }, [userId]);

  useEffect(() => {
    classroomStateRef.current = classroomState;
    if (!classroomState) return;
    setProject((current) => ({ ...current, language: classroomState.language, source_code: classroomState.source, stdin: classroomState.stdin }));
    setStdout(classroomState.stdout);
    setStderr(classroomState.stderr);
    setStatus((classroomState.status || 'READY') as CodingExecutionStatus);
    setStatusMessage(labels[(classroomState.status || 'READY') as CodingExecutionStatus] || classroomState.status || 'Ready');
    setAiEnabled(classroomState.ai_enabled === true);
  }, [classroomState?.language, classroomState?.source, classroomState?.stdin, classroomState?.stdout, classroomState?.stderr, classroomState?.status, classroomState?.ai_enabled]);

  const publishClassroomCode = (changes: Partial<ClassroomCodeState>) => {
    const current = classroomStateRef.current;
    if (!current || !onClassroomChange || (changes.ai_enabled !== undefined && !classroomSettingsEditable)) return;
    const next = { ...current, ...changes };
    classroomStateRef.current = next;
    onClassroomChange(next);
  };
  const updateLanguage = (value: CodingLanguage) => {
    if (classroomState && !classroomSettingsEditable) return;
    const source_code = classroomState ? codingStarterCode[value] : project.source_code;
    setProject((current) => ({ ...current, language: value, source_code }));
    setResult(null); setStdout(''); setStderr(''); setTestResults([]); setAiAnswer('');
    if (classroomState) publishClassroomCode({ language: value, source: source_code, stdout: '', stderr: '', status: 'READY', diagnostics: '' });
  };
  const toggleClassroomAi = () => {
    if (!classroomState || !classroomSettingsEditable) return;
    const next = !aiEnabled;
    setAiEnabled(next);
    publishClassroomCode({ ai_enabled: next });
  };
  const save = async () => {
    setSaving(true); setError('');
    try { const saved = await codingLabService.saveProject(userId, project); setProject(saved); setSavedAt(new Date().toLocaleTimeString()); await refresh(saved.id); }
    catch (cause: any) { setError(cause?.message || 'Could not save the project.'); }
    finally { setSaving(false); }
  };
  const createNew = (value = language) => {
    if (project.source_code.trim() && !window.confirm('Start a new project? Save your current edits first if you want to keep them.')) return;
    setProject(freshProject(value, userId)); setResult(null); setStdout(''); setStderr(''); setTestResults([]); setAiAnswer(''); setSavedAt('');
  };
  const openSaved = (id: string) => { const found = projects.find((item) => item.id === id); if (!found) return; setProject(found); setResult(null); setStdout(''); setStderr(''); setTestResults([]); setAiAnswer(''); setSavedAt(new Date(found.updated_at).toLocaleTimeString()); void refresh(found.id); };
  const duplicate = async () => {
    try { const copy = codingLabService.createProject(language, userId, `${project.title} copy`.slice(0, 100), project.source_code, project.stdin, project.test_cases); const saved = await codingLabService.saveProject(userId, copy); setProject(saved); await refresh(saved.id); }
    catch (cause: any) { setError(cause?.message || 'Could not duplicate project.'); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${project.title}” and its submission history?`)) return;
    try { await codingLabService.deleteProject(userId, project.id); setProject(freshProject(language, userId)); setSubmissions([]); setResult(null); setStdout(''); setStderr(''); await refresh(null); }
    catch (cause: any) { setError(cause?.message || 'Could not delete project.'); }
  };
  const run = async (stdin = project.stdin, showOutput = true): Promise<CodingResult | null> => {
    if (runLock.current) return null;
    if (compactView && showOutput) setPanel('output');
    runLock.current = true;
    setError(''); setAiAnswer(''); setResult(null); setStdout(''); setStderr(''); setProgress(null); setIsRunning(true); setStatus('INITIALIZING'); setStatusMessage('Starting browser worker…');
    try {
      const done = await codingExecutionService.execute({ language, source: project.source_code, stdin, timeoutMs: 20_000 }, (update) => {
        if (update.status) setStatus(update.status);
        if (update.message) setStatusMessage(update.message);
        if (typeof update.progress === 'number') setProgress(update.progress);
        if (update.output?.stream === 'stdout') setStdout((value) => (value + update.output!.text).slice(0, 32_000));
        if (update.output?.stream === 'stderr') setStderr((value) => (value + update.output!.text).slice(0, 32_000));
      });
      setResult(done); setStatus(done.status); setStatusMessage(labels[done.status]); setStdout(done.stdout); setStderr(done.stderr);
      if (classroomState) publishClassroomCode({ language, source: project.source_code, stdin, stdout: done.stdout, stderr: done.stderr, status: done.status, diagnostics: done.diagnostics });
      if ((compactWorkspace || classroomState) && aiEnabled && done.status !== 'COMPLETED') {
        setAiAction('debug');
        void requestAi('debug', done);
      }
      learningIntelligence.recordEvent({ studentId: userId, eventType: 'coding_attempt', module: 'coding', relatedResourceId: project.id, idempotencyKey: `coding-attempt:${project.id}:${crypto.randomUUID()}`, metadata: { language, status: done.status, durationMs: done.durationMs } });
      try { await codingLabService.addSubmission(userId, project.id, language, done); await refresh(project.id); }
      catch (cause: any) { setError(cause?.message || 'Execution worked, but its history could not be saved.'); }
      return done;
    } catch (cause: any) {
      const message = String(cause?.message || '');
      if (/already running|just submitted/i.test(message)) return null;
      const cancelled = message.toLowerCase().includes('stopped');
      setStatus(cancelled ? 'CANCELLED' : 'UNAVAILABLE'); setStatusMessage(cancelled ? 'Execution stopped.' : 'The worker could not complete execution.');
      if (classroomState) publishClassroomCode({ language, source: project.source_code, stdin, status: cancelled ? 'CANCELLED' : 'UNAVAILABLE', diagnostics: cause?.message || 'The worker could not complete execution.' });
      if (!cancelled) setError(cause?.message || 'The worker failed.');
      return null;
    } finally { runLock.current = false; setIsRunning(false); setProgress(null); }
  };
  const stop = () => { codingExecutionService.stop(); setStatus('CANCELLED'); setStatusMessage('Worker terminated.'); setIsRunning(false); };
  const runChecks = async (cases: CodingTestCase[]) => {
    if (isRunning || !cases.length) return;
    const checked: TestResult[] = [];
    for (const item of cases) {
      const done = await run(item.stdin, false);
      if (!done) break;
      const actual = normalizeProgramOutput(done.stdout);
      const expected = normalizeProgramOutput(item.expectedOutput);
      checked.push({ id: item.id, name: item.name, passed: done.status === 'COMPLETED' && actual === expected, actual, expected, status: done.status });
      setTestResults([...checked]);
      if (done.status === 'TIMEOUT' || done.status === 'UNAVAILABLE') break;
    }
    if (checked.length === cases.length) {
      const isGuidedPractice = cases.length === 1 && cases[0].id === practice.id;
      const difficulty = practice.difficulty === 'Beginner' ? 0.2 : practice.difficulty === 'Advanced' ? 0.8 : 0.5;
      learningIntelligence.recordEvent({
        studentId: userId,
        eventType: 'coding_test_result',
        module: 'coding',
        topicId: isGuidedPractice ? practice.topic : undefined,
        relatedResourceId: cases.map((item) => item.id).join(','),
        difficulty: isGuidedPractice ? difficulty : undefined,
        result: checked.every((item) => item.passed),
        confidence: 1,
        idempotencyKey: `coding-assessment:${project.id}:${crypto.randomUUID()}`,
        metadata: { testCount: checked.length, passedCount: checked.filter((item) => item.passed).length, language }
      });
    }
  };
  const addTest = () => {
    const item: CodingTestCase = { id: crypto.randomUUID(), name: testName.trim() || `Case ${project.test_cases.length + 1}`, stdin: project.stdin, expectedOutput: testExpected };
    setProject((current) => ({ ...current, test_cases: [...current.test_cases, item] }));
    setTestName(`Case ${project.test_cases.length + 2}`); setTestExpected('');
  };
  const requestAi = async (action: (typeof aiActions)[number][0] = aiAction, execution: CodingResult | null = result) => {
    if (!project.source_code.trim() || ((compactWorkspace || classroomState) && !aiEnabled)) return;
    setAiBusy(true); setAiAnswer(''); setError(''); setAiAction(action);
    const diagnostics = action === 'debug' ? `Latest execution status: ${execution?.status || status}.\nCompiler/runtime diagnostics: ${execution?.diagnostics || stderr || '(none)'}.\nstdout: ${execution?.stdout || stdout || '(empty)'}.\nstderr: ${execution?.stderr || stderr || '(empty)'}.` : '';
    try {
      const response = await apiService.askCodingAssistant({
        action, language, source: project.source_code, question: diagnostics, classroomId,
        execution: execution ? { status: execution.status, stdout: execution.stdout, stderr: execution.stderr, diagnostics: execution.diagnostics, durationMs: execution.durationMs, provider: execution.provider, exitCode: execution.exitCode } : null
      });
      setAiAnswer(response.answer);
    } catch (cause: any) { setError(cause?.message || 'NEXORA AI coding help is unavailable.'); }
    finally { setAiBusy(false); }
  };
  const askAi = () => void requestAi(aiAction, result);
  const download = (requestedExtension?: 'py' | 'c' | 'cpp') => {
    const extension = requestedExtension || (language === 'python' ? 'py' : language === 'cpp' ? 'cpp' : 'c');
    const title = (project.title || 'nexora-classroom').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'nexora-classroom';
    const filename = `${title}.${extension}`;
    try {
      const url = URL.createObjectURL(new Blob([project.source_code], { type: 'text/plain;charset=utf-8' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.style.display = 'none';
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSavedAt(`Downloaded ${filename}`); setError('');
    } catch (cause: any) { setError(cause?.message || 'Could not download the source file. Check your browser download settings.'); }
  };
  const downloadPdf = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) { setError('Allow pop-ups for this site to create the PDF.'); return; }
    const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
    const lines = project.source_code.split(/\r\n|\r|\n/).map((line, index) => `${String(index + 1).padStart(3, ' ')}  ${line}`).join('\n');
    const documentTitle = `${project.title || 'NEXORA Coding Lab'} — ${language.toUpperCase()}`;
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escape(documentTitle)}</title><style>@page{size:A4;margin:16mm}body{font:12px Arial,sans-serif;color:#111}h1{font-size:18px}h2{font-size:13px;margin-top:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid #ddd;padding:12px;font:10px/1.5 Consolas,monospace}.meta{color:#555;font-size:11px}</style></head><body><h1>${escape(documentTitle)}</h1><p class="meta">Generated by NEXORA Coding Lab</p><h2>Source code</h2><pre>${escape(lines)}</pre><h2>Program input</h2><pre>${escape(project.stdin || '(empty)')}</pre><h2>Latest output</h2><pre>${escape(output || 'No run output yet.')}</pre><script>window.onload=()=>setTimeout(()=>window.print(),250)</script></body></html>`);
    printWindow.document.close();
    setSavedAt('PDF print dialog opened'); setError(''); setExportMenuOpen(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { setError('Clipboard access is unavailable in this browser.'); } };
  const practiceClick = () => { setProject((current) => ({ ...current, stdin: practice.stdin })); void runChecks([{ id: practice.id, name: practice.title, stdin: practice.stdin, expectedOutput: practice.expected }]); };
  const compactView = compactWorkspace || Boolean(classroomState);
  const fileExportControl = <div className="relative"><button type="button" aria-expanded={exportMenuOpen} onClick={() => setExportMenuOpen((open) => !open)} title="Download source or PDF" className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-[10px] font-semibold text-slate-200 hover:bg-slate-800"><Download className="h-3 w-3" />Export</button>{exportMenuOpen && <div role="menu" aria-label="Download format" className="absolute right-0 top-full z-50 mt-1 min-w-36 rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl">{([['py', 'Python source · .py'], ['c', 'C source · .c'], ['cpp', 'C++ source · .cpp']] as const).map(([extension, label]) => <button key={extension} role="menuitem" onClick={() => { download(extension); setExportMenuOpen(false); }} className="block w-full rounded px-2.5 py-2 text-left text-[10px] font-semibold text-slate-200 hover:bg-slate-800">{label}</button>)}<button role="menuitem" onClick={downloadPdf} className="block w-full rounded px-2.5 py-2 text-left text-[10px] font-semibold text-slate-200 hover:bg-slate-800">Print / save as PDF</button></div>}</div>;
  const containerClass = fullscreen ? 'fixed inset-0 z-[90] flex min-h-0 flex-col overflow-hidden bg-slate-950 p-2' : compactView ? 'relative flex h-full min-h-0 flex-col overflow-hidden bg-slate-950' : 'space-y-5';
  const editorHeight = compactView ? '100%' : fullscreen ? 'min(67vh,720px)' : 'min(55vh,540px)';

  return (
    <section className={containerClass} aria-label="NEXORA Coding Lab">
      {(!compactView || (studioOptionsOpen && !classroomState)) && <header className={`${compactView ? 'absolute inset-x-2 top-12 z-40 max-h-[75dvh] overflow-auto rounded-xl border border-slate-700 bg-slate-950 p-4 shadow-2xl' : 'rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 p-5 shadow-xl sm:p-7'}`}>
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-2xl"><span className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-500/20 bg-cyan-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-cyan-300"><Braces className="h-3.5 w-3.5" /> Developer Studio</span><h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">Coding Lab</h1><p className="mt-2 text-sm leading-relaxed text-slate-400">Write, compile, and practice C, C++ and Python in your browser. Code runs in a WebAssembly worker and is not sent to an execution server.</p></div>
          <div className="flex flex-wrap gap-2"><button onClick={() => createNew()} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200"><FilePlus2 className="h-4 w-4" /> New</button><button onClick={() => void duplicate()} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200"><Copy className="h-4 w-4" /> Duplicate</button><button onClick={() => void remove()} className="inline-flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-950/20 px-3 py-2 text-xs font-semibold text-rose-300"><Trash2 className="h-4 w-4" /> Delete</button></div>
        </div>
        <div className="mt-6 grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Project name<input value={project.title} maxLength={100} onChange={(event) => setProject((current) => ({ ...current, title: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-semibold text-white outline-none focus:border-cyan-500" /></label>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Saved projects<select value={projects.some((item) => item.id === project.id) ? project.id : ''} onChange={(event) => openSaved(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-cyan-500"><option value="">Choose a saved project…</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.language.toUpperCase()}</option>)}</select></label>
        </div>
      <p className="mt-2 text-[11px] text-slate-500">{guest ? 'Guest projects stay in this browser. Sign in with Google to sync private projects when cloud project storage is available.' : `Private projects belong to your signed-in account${displayName ? `, ${displayName}` : ''}; they sync to cloud storage when available and otherwise stay in this browser.`}{savedAt && <span className="ml-2 text-emerald-400">Saved {savedAt}</span>}</p>
      </header>}
      <div className={`${compactView ? 'grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(250px,.85fr)]' : 'grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(350px,.8fr)]'}`}>
        <div className={`${compactView ? 'flex min-h-0 min-w-0 flex-col' : 'min-w-0 space-y-4'}`}>
          <div className={`${compactView ? 'flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-800 bg-[#111827]' : 'overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] shadow-lg'}`}>
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 bg-slate-900/80 px-2 py-1"><div className="flex items-center gap-2"><select value={language} onChange={(event) => updateLanguage(event.target.value as CodingLanguage)} disabled={Boolean(classroomState && !classroomSettingsEditable)} aria-label="Programming language" className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-bold text-cyan-200"><option value="c">C · C11</option><option value="cpp">C++ · C++17</option><option value="python">Python · CPython</option></select><span className="hidden text-[10px] text-slate-500 sm:inline">{language === 'python' ? 'Pyodide' : 'Clang 22'} · WASM</span></div>{compactView && <div className="flex items-center gap-1">{classroomState ? classroomSettingsEditable ? <button type="button" aria-pressed={aiEnabled} onClick={toggleClassroomAi} className={`rounded-md border px-2 py-1 text-[10px] font-bold ${aiEnabled ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>AI {aiEnabled ? 'ON' : 'OFF'}</button> : <span className="rounded-md border border-slate-700 px-2 py-1 text-[10px] text-slate-400">Teacher AI {aiEnabled ? 'ON' : 'OFF'}</span> : <button type="button" aria-pressed={aiEnabled} onClick={() => setAiEnabled((value) => !value)} className={`rounded-md border px-2 py-1 text-[10px] font-bold ${aiEnabled ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>AI {aiEnabled ? 'ON' : 'OFF'}</button>}
            {!classroomState && <button type="button" onClick={() => setStudioOptionsOpen((open) => !open)} aria-expanded={studioOptionsOpen} className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] font-semibold text-slate-200"><Braces className="mr-1 inline h-3 w-3" />Studio options</button>}<button disabled={isRunning} onClick={() => void save()} title="Save to Coding Lab" aria-label="Save project" className="rounded-md border border-slate-700 bg-slate-950 p-1.5 text-slate-300 disabled:opacity-50"><Save className="h-3.5 w-3.5" /></button>{fileExportControl}
            <button disabled={isRunning || Boolean(classroomState && !classroomEditable)} onClick={() => { if (window.confirm('Reset this editor to its starter example?')) { const resetInput = !classroomState || classroomSettingsEditable; setProject((current) => ({ ...current, source_code: codingStarterCode[language], ...(resetInput ? { stdin: '' } : {}) })); setResult(null); setStdout(''); setStderr(''); publishClassroomCode({ source: codingStarterCode[language], ...(resetInput ? { stdin: '' } : {}), stdout: '', stderr: '', status: 'READY', diagnostics: '' }); } }} title="Reset code" className="rounded-md border border-slate-700 bg-slate-950 p-1.5 text-slate-300 disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" /></button><button onClick={() => setFullscreen((value) => !value)} title="Toggle full screen" aria-label="Toggle full screen" className="rounded-md border border-slate-700 bg-slate-950 p-1.5 text-slate-400"><Maximize2 className="h-3.5 w-3.5" /></button></div>}
            {!compactView && <div className="flex items-center gap-2"><button disabled={isRunning} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px] font-semibold text-slate-300 disabled:opacity-50"><Save className="h-3.5 w-3.5" />{saving ? 'Saving…' : 'Save'}</button><button disabled={isRunning} onClick={() => { if (window.confirm('Reset this editor to its starter example?')) { setProject((current) => ({ ...current, source_code: codingStarterCode[language], stdin: '' })); setResult(null); setStdout(''); setStderr(''); } }} title="Reset code" className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-slate-300"><RotateCcw className="h-3.5 w-3.5" /></button>{fileExportControl}<button onClick={() => setFullscreen((value) => !value)} title="Toggle full screen" className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-slate-400"><Maximize2 className="h-4 w-4" /></button></div>}</div>
            <div className={compactView ? 'min-h-0 flex-1 overflow-auto' : ''} onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !isRunning) { event.preventDefault(); void run(); } }}><CodeMirror value={project.source_code} height={editorHeight} theme={oneDark} extensions={[languageExtension]} onChange={(value) => { setProject((current) => ({ ...current, source_code: value })); publishClassroomCode({ source: value }); }} editable={!classroomState || classroomEditable} basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, bracketMatching: true, autocompletion: true }} aria-label={`${language} editor`} /></div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/70 px-3 py-2.5"><span className="flex items-center gap-2 text-[10px] text-slate-500"><i className={`h-2 w-2 rounded-full ${isRunning ? 'animate-pulse bg-amber-400' : status === 'COMPLETED' ? 'bg-emerald-400' : status.includes('ERROR') || status === 'TIMEOUT' ? 'bg-rose-400' : 'bg-slate-600'}`} />{statusMessage}{savedAt && <span className="hidden text-emerald-300 sm:inline">· {savedAt}</span>}</span><div className="flex gap-2">{isRunning && <button onClick={stop} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-bold text-rose-300"><Square className="h-3.5 w-3.5 fill-current" /> Stop</button>}<button disabled={isRunning} onClick={() => void run()} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50"><Play className="h-4 w-4 fill-current" /> Run <kbd className="hidden rounded bg-black/10 px-1.5 py-0.5 text-[9px] sm:inline">Ctrl ↵</kbd></button></div></div>
          </div>
          <div className={`${compactView ? 'hidden' : 'grid gap-4 lg:grid-cols-2'}`}>
            <label className="block rounded-2xl border border-slate-800 bg-slate-900/70 p-3"><span className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Program input · stdin{classroomState && !classroomSettingsEditable ? ' · teacher controlled' : ''}</span><textarea value={project.stdin} disabled={Boolean(classroomState && !classroomSettingsEditable)} onChange={(event) => { if (classroomState && !classroomSettingsEditable) return; const stdin = event.target.value; setProject((current) => ({ ...current, stdin })); publishClassroomCode({ stdin }); }} spellCheck={false} rows={5} placeholder={'Input passed to scanf, cin, or input()…\nExample: 5\n1 2 3 4 5'} className="w-full resize-y rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-200 outline-none placeholder:text-slate-600 focus:border-cyan-500" /></label>
            <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-950 p-3"><div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Output terminal</span><button onClick={() => void copy()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-slate-500 hover:text-white">{copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}{copied ? 'Copied' : 'Copy'}</button></div><pre aria-live="polite" className="mt-2 min-h-32 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-black/40 p-3 font-mono text-xs leading-5 text-slate-200">{output || (isRunning ? 'Program is starting…' : 'Program output will appear here.')}{result?.outputTruncated ? '\n[Output truncated at 32 KB.]' : ''}</pre>{result && result.status !== 'COMPLETED' && <p role="status" className="mt-2 rounded-lg border border-amber-500/20 bg-amber-950/20 p-2 text-[11px] text-amber-200">{errorLine ? `Problem detected near line ${errorLine}.` : 'The compiler or runtime reported a problem.'} {classroomState && aiEnabled ? 'NEXORA AI is analyzing the diagnostics.' : 'Review the diagnostics above or turn AI on for guided help.'}</p>}<div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500"><b className={status === 'COMPLETED' ? 'text-emerald-400' : status.includes('ERROR') || status === 'TIMEOUT' ? 'text-rose-400' : ''}>{labels[status]}</b>{result && <><span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />Program: {result.durationMs} ms</span>{result.totalMs !== undefined && <span>Total: {result.totalMs} ms</span>}{result.compileMs !== undefined && <span>Compile: {result.compileMs} ms</span>}{result.runMs !== undefined && <span>Run: {result.runMs} ms</span>}<span>{result.provider}</span><span>Memory unavailable in browser</span></>}</div></div>
          </div>
          {progress !== null && <div className="rounded-xl border border-cyan-500/20 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-200"><div className="flex justify-between"><span>First-use compiler download</span><span>{Math.round(progress * 100)}%</span></div><div className="mt-2 h-1.5 rounded-full bg-slate-800"><div className="h-1.5 rounded-full bg-cyan-400" style={{ width: `${progress * 100}%` }} /></div></div>}
        </div>
        {compactView ? (
          <aside className="grid max-h-[36dvh] min-h-0 grid-rows-[auto_1fr] overflow-hidden border-t border-slate-800 bg-slate-950 lg:max-h-none lg:border-l lg:border-t-0">
            <nav className="flex flex-wrap gap-1 border-b border-slate-800 p-1">
              {([['input', 'Input', Terminal], ['output', 'Output', Play], ['practice', 'Practice', BookOpen], ['tests', 'Tests', ListChecks], ['history', 'Submissions', History], ['ai', 'NEXORA AI', Bot]] as const).map(([value, label, Icon]) => (
                <button key={value} type="button" role="tab" aria-selected={panel === value} onClick={() => setPanel(value)} className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[10px] font-bold transition-colors duration-150 ${panel === value ? 'bg-cyan-400/15 text-cyan-200' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}><Icon className="h-3 w-3" />{label}</button>
              ))}
            </nav>
            <div role="tabpanel" className="min-h-0 overflow-y-auto p-2 motion-safe:animate-in motion-safe:fade-in duration-150">
              {panel === 'input' && <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Program input · stdin<textarea value={project.stdin} disabled={Boolean(classroomState && !classroomSettingsEditable)} onChange={(event) => { if (classroomState && !classroomSettingsEditable) return; const stdin = event.target.value; setProject((current) => ({ ...current, stdin })); publishClassroomCode({ stdin }); }} spellCheck={false} rows={6} placeholder="Input passed to scanf, cin, or input()…" className="mt-1 w-full resize-y rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-xs leading-5 text-emerald-200 outline-none focus:border-cyan-500" /></label>}
              {panel === 'output' && <><div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400"><span>Output terminal</span><button onClick={() => void copy()} className="normal-case text-slate-400 hover:text-white">{copied ? 'Copied' : 'Copy'}</button></div><pre aria-live="polite" className="mt-2 max-h-[calc(100dvh-260px)] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-black/40 p-2 font-mono text-[11px] leading-4 text-slate-200">{output || (isRunning ? 'Program is starting…' : 'Program output will appear here.')}</pre>{result && result.status !== 'COMPLETED' && <p role="status" className="mt-2 text-[10px] text-amber-200">{errorLine ? `Problem detected near line ${errorLine}.` : 'Compiler reported an error but did not identify a valid source line.'} {aiEnabled ? 'NEXORA AI is analyzing the diagnostics.' : 'Review the diagnostics or turn AI on for guided help.'}</p>}</>}
              {panel === 'practice' && <div className="space-y-2"><select value={practiceId} onChange={(event) => setPracticeId(event.target.value)} className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-[10px] text-white">{codingPracticeProblems.map((item) => <option key={item.id} value={item.id}>{item.difficulty} · {item.title}</option>)}</select><p className="text-[11px] leading-4 text-slate-400">{practice.description}</p><p className="font-mono text-[10px] text-emerald-300">Expected: {practice.expected}</p><button disabled={isRunning} onClick={practiceClick} className="rounded-md bg-emerald-500/10 px-2 py-1.5 text-[10px] font-bold text-emerald-300">Run sample check</button>{testResults.map((item) => <p key={item.id} className="text-[10px] text-slate-300">{item.name}: {item.passed ? 'Passed' : 'Failed'} — {item.actual}</p>)}</div>}
              {panel === 'tests' && <div className="space-y-2"><input value={testName} onChange={(event) => setTestName(event.target.value)} aria-label="Test case name" className="w-full rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-white"/><textarea value={testExpected} onChange={(event) => setTestExpected(event.target.value)} aria-label="Expected test output" rows={3} placeholder="Expected output" className="w-full rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 font-mono text-[10px] text-white"/><button onClick={addTest} className="rounded-md border border-slate-700 px-2 py-1.5 text-[10px] text-slate-200">Add current stdin as a test</button><button disabled={isRunning || !project.test_cases.length} onClick={() => void runChecks(project.test_cases)} className="rounded-md bg-cyan-500/10 px-2 py-1.5 text-[10px] text-cyan-200">Run {project.test_cases.length} tests</button>{project.test_cases.map((item) => <p key={item.id} className="text-[10px] text-slate-400">{item.name}: expects {item.expectedOutput || '(empty)'}</p>)}</div>}
              {panel === 'history' && <div className="space-y-2">{submissions.length ? submissions.map((item) => <button key={item.id} onClick={() => { setStatus(item.status); setResult({ status: item.status, stdout: item.stdout, stderr: item.stderr, diagnostics: item.diagnostics, durationMs: item.duration_ms, provider: item.provider, exitCode: item.exit_code, outputTruncated: false }); setStdout(item.stdout); setStderr(item.stderr); setPanel('output'); }} className="w-full rounded-md border border-slate-800 bg-slate-900 p-2 text-left"><span className="text-[10px] font-bold text-slate-300">{labels[item.status]}</span><span className="ml-2 text-[9px] text-slate-500">{new Date(item.created_at).toLocaleTimeString()}</span><span className="block truncate font-mono text-[9px] text-slate-400">{item.stdout || item.diagnostics || item.stderr}</span></button>) : <p className="text-[10px] text-slate-500">Run code to save a result here.</p>}</div>}
              {panel === 'ai' && <div className="space-y-2"><select value={aiAction} onChange={(event) => setAiAction(event.target.value as typeof aiAction)} className="w-full rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-200">{aiActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><button disabled={aiBusy || !project.source_code.trim() || !aiEnabled} onClick={() => void askAi()} className="rounded-md bg-cyan-500/15 px-2.5 py-1.5 text-[10px] font-bold text-cyan-200 disabled:opacity-40">{!aiEnabled ? 'Turn AI on to ask NEXORA' : aiBusy ? 'Thinking…' : `Ask AI to ${aiActions.find(([value]) => value === aiAction)?.[1].toLowerCase()}`}</button>{aiAnswer && <div className="max-h-[55dvh] overflow-auto rounded-md bg-slate-900 p-2 text-[10px] text-slate-300"><StudyNoteRenderer content={aiAnswer} /></div>}</div>}
            </div>
          </aside>
        ) : <aside className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80"><nav className="flex border-b border-slate-800">{(['practice', 'tests', 'history'] as const).map((value) => <button key={value} onClick={() => setPanel(value)} className={`flex-1 px-3 py-3 text-[11px] font-bold capitalize ${panel === value ? 'border-b-2 border-cyan-400 text-cyan-300' : 'text-slate-500 hover:text-white'}`}>{value === 'tests' ? 'Test cases' : value === 'history' ? 'Submissions' : 'Practice'}</button>)}</nav>
            {panel === 'practice' && <div className="space-y-3 p-4"><label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">University practice<select value={practiceId} onChange={(event) => setPracticeId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-slate-100">{codingPracticeProblems.map((item) => <option key={item.id} value={item.id}>{item.difficulty} · {item.title}</option>)}</select></label><div className="rounded-xl border border-slate-800 bg-slate-950 p-3"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold text-white">{practice.title}</h2><span className="rounded-full bg-cyan-500/10 px-2 py-1 text-[9px] font-bold text-cyan-300">{practice.topic}</span></div><p className="mt-2 text-xs leading-relaxed text-slate-400">{practice.description}</p><button onClick={() => setProject((current) => ({ ...current, stdin: practice.stdin }))} className="mt-3 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[10px] text-slate-300">Load sample input</button></div><div className="rounded-xl border border-slate-800 bg-slate-950 p-3"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Visible sample output</span><pre className="mt-2 whitespace-pre-wrap font-mono text-xs text-emerald-300">{practice.expected}</pre><p className="mt-2 text-[10px] text-amber-300/80">These browser-run checks are visible to students; they are not secret judge cases.</p></div><button disabled={isRunning} onClick={practiceClick} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs font-bold text-emerald-300 disabled:opacity-50"><FlaskConical className="h-4 w-4" /> Run sample check</button>{testResults.map((item) => <div key={item.id} className={`rounded-xl border p-2.5 text-xs ${item.passed ? 'border-emerald-500/20 bg-emerald-950/20 text-emerald-300' : 'border-rose-500/20 bg-rose-950/20 text-rose-300'}`}><div className="flex justify-between font-semibold"><span>{item.name}</span><span>{item.passed ? 'Passed' : labels[item.status as CodingExecutionStatus] || 'Failed'}</span></div>{!item.passed && <details className="mt-2 text-[10px]"><summary className="cursor-pointer">Show expected / actual</summary><pre className="mt-1 whitespace-pre-wrap">Expected: {item.expected}{'\n'}Actual: {item.actual}</pre></details>}</div>)}</div>}
            {panel === 'tests' && <div className="space-y-3 p-4"><p className="text-xs leading-relaxed text-slate-400">Add visible stdin and stdout checks for the current source.</p><label className="block text-[10px] text-slate-500">Case name<input value={testName} onChange={(event) => setTestName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white" /></label><label className="block text-[10px] text-slate-500">Expected output<textarea value={testExpected} onChange={(event) => setTestExpected(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 font-mono text-xs text-emerald-200" /></label><button onClick={addTest} className="w-full rounded-lg border border-slate-700 py-2 text-xs font-semibold text-slate-300">Add current stdin as a test</button>{project.test_cases.map((item) => <div key={item.id} className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5"><div className="min-w-0 flex-1"><b className="text-xs text-slate-200">{item.name}</b><pre className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap text-[10px] text-slate-500">stdin: {item.stdin || '(empty)'}{'\n'}expected: {item.expectedOutput}</pre></div><button aria-label={`Remove ${item.name}`} onClick={() => setProject((current) => ({ ...current, test_cases: current.test_cases.filter((test) => test.id !== item.id) }))} className="p-1 text-slate-600 hover:text-rose-300"><X className="h-4 w-4" /></button></div>)}<button disabled={isRunning || !project.test_cases.length} onClick={() => void runChecks(project.test_cases)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500/10 px-3 py-2.5 text-xs font-bold text-cyan-300 disabled:opacity-40"><FlaskConical className="h-4 w-4" /> Run {project.test_cases.length} case{project.test_cases.length === 1 ? '' : 's'}</button></div>}
            {panel === 'history' && <div className="max-h-[470px] space-y-2 overflow-y-auto p-3">{submissions.length === 0 && <p className="p-3 text-xs text-slate-500">No submissions yet. Run code to save a result.</p>}{submissions.map((item) => <button key={item.id} onClick={() => { setStatus(item.status); setResult({ status: item.status, stdout: item.stdout, stderr: item.stderr, diagnostics: item.diagnostics, durationMs: item.duration_ms, provider: item.provider, exitCode: item.exit_code, outputTruncated: false }); setStdout(item.stdout); setStderr(item.stderr); }} className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-left"><span className={`text-[10px] font-bold ${item.status === 'COMPLETED' ? 'text-emerald-400' : 'text-rose-300'}`}>{labels[item.status]}</span><span className="ml-2 text-[10px] text-slate-500">{new Date(item.created_at).toLocaleString()}</span><span className="mt-1 block truncate font-mono text-[10px] text-slate-400">{item.stdout || item.diagnostics || item.stderr || 'No output'}</span></button>)}</div>}
          </div>
          <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-950/35 to-slate-950 p-4"><div className="flex items-center gap-2 text-xs font-bold text-cyan-200"><Bot className="h-4 w-4" /> Ask NEXORA AI</div><p className="mt-1 text-[10px] leading-relaxed text-slate-500">Uses NEXORA's server-side AI routing. Suggestions are not compiled automatically.</p><div className="mt-3 grid grid-cols-2 gap-2"><select value={aiAction} onChange={(event) => setAiAction(event.target.value as typeof aiAction)} className="col-span-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-200">{aiActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><button disabled={aiBusy || !project.source_code.trim() || Boolean(classroomState && !aiEnabled)} onClick={() => void askAi()} className="col-span-2 rounded-lg bg-cyan-500/15 px-3 py-2 text-xs font-bold text-cyan-200 disabled:opacity-40">{aiBusy ? 'Thinking…' : `Ask AI to ${aiActions.find(([value]) => value === aiAction)?.[1].toLowerCase()}`}</button></div>{aiAnswer && <><div className="mt-3 max-h-72 overflow-y-auto overflow-x-hidden rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs leading-relaxed text-slate-300"><StudyNoteRenderer content={aiAnswer} /></div><MaterialSavePanel key={`${project.id}_${aiAction}_${aiAnswer.length}`} idempotencyKey={`coding_${project.id}_${aiAction}_${aiAnswer.length}`} title={`${project.title} — ${aiActions.find(([value]) => value === aiAction)?.[1] || 'AI help'}`} category="Coding" subject={language.toUpperCase()} description={`Coding Lab ${aiAction} help for ${project.title}.`} fileName={`${project.title.replace(/[^a-z0-9-_]+/gi, '_')}_${language}.md`} mimeType="text/markdown" content={`# ${project.title}\n\n## ${language} source\n\n\`\`\`${language}\n${project.source_code}\n\`\`\`\n\n## AI ${aiAction}\n\n${aiAnswer}\n\n## Latest execution output\n\n\`\`\`text\n${output || 'No execution result attached.'}\n\`\`\``} /></>}</div>
        </aside>}
      </div>
      {!compactView && <div className="grid gap-3 md:grid-cols-3"><p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[10px] leading-relaxed text-slate-400"><b className="text-cyan-300">Private by design.</b> Programs run in your browser and are not sent to an execution server. Projects and run history sync to your account when cloud storage is available; otherwise they stay in this browser.</p><p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[10px] leading-relaxed text-slate-400"><b className="text-cyan-300">Browser sandbox limits.</b> WebAssembly workers can be stopped, but they are not the same as a hardened remote judge. Keep your browser updated.</p><p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[10px] leading-relaxed text-slate-400"><b className="text-cyan-300">Compatibility.</b> Python uses the standard library by default. WASI limits native OS calls, networking, threads, and some libraries. Browser memory use is not available.</p></div>}
      {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/20 bg-rose-950/30 px-4 py-3 text-xs text-rose-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X className="h-4 w-4" /></button></div>}
      {fullscreen && <button onClick={() => setFullscreen(false)} className="fixed bottom-5 right-5 z-[95] inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-bold text-white shadow-xl"><X className="h-4 w-4" /> Exit full screen</button>}
    </section>
  );
};
