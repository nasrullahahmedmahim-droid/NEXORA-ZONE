import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';
import { Bot, Braces, Check, Clock3, Copy, Download, FilePlus2, FlaskConical, Maximize2, Play, RotateCcw, Save, Square, Trash2, X } from 'lucide-react';
import { apiService } from '../../services/api';
import { codingExecutionService, normalizeProgramOutput } from '../../services/codingExecution';
import type { CodingExecutionStatus, CodingLanguage, CodingProject, CodingResult, CodingSubmission, CodingTestCase } from '../../services/codingExecution';
import { codingLabService, codingPracticeProblems, codingStarterCode } from '../../services/codingLab';
import { MaterialSavePanel } from '../study/MaterialSavePanel';
import { StudyNoteRenderer } from '../study/StudyNoteRenderer';
import type { ClassroomCodeState } from '../../services/classroom';
import { learningIntelligence } from '../../services/learningIntelligence';

type Props = { userId: string; displayName?: string };
type TestResult = { id: string; name: string; passed: boolean; actual: string; expected: string; status: string };
export const ClassroomCodePresentation: React.FC<{ state: ClassroomCodeState; editable: boolean; onChange: (state: ClassroomCodeState) => void; onRun: (state: ClassroomCodeState) => Promise<void> }> = ({ state, editable, onChange, onRun }) => {
  const [running, setRunning] = useState(false);
  const extension = useMemo(() => state.language === 'python' ? python() : cpp(), [state.language]);
  const update = (changes: Partial<ClassroomCodeState>) => onChange({ ...state, ...changes });
  const execute = async () => { setRunning(true); try { await onRun({ ...state, status: 'RUNNING', stdout: '', stderr: '', diagnostics: '' }); } finally { setRunning(false); } };
  return <section className="overflow-hidden rounded-2xl border border-slate-700 bg-[#111827] text-white" aria-label="Shared classroom code environment">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 bg-slate-900 px-4 py-3"><div><div className="font-bold">Code Environment · WebAssembly</div><p className="text-xs text-slate-400">C, C++ and Python execute locally in the teacher’s browser.</p></div><div className="flex items-center gap-2"><select aria-label="Programming language" disabled={!editable} value={state.language} onChange={(event) => update({ language: event.target.value as CodingLanguage, ...codingStarterCode[event.target.value as CodingLanguage] ? { source: codingStarterCode[event.target.value as CodingLanguage] } : {} })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-cyan-200"><option value="c">C · C11</option><option value="cpp">C++ · C++17</option><option value="python">Python</option></select><button disabled={!editable || running} onClick={() => void execute()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"><Play size={14}/>{running ? 'Running…' : 'Run'}</button></div></header>
    <div className="grid min-w-0 xl:grid-cols-[minmax(0,1.4fr)_minmax(260px,.7fr)]"><div className="min-w-0"><CodeMirror value={state.source} height="min(58vh,620px)" theme={oneDark} extensions={[extension]} editable={editable} onChange={(source) => update({ source })} basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, bracketMatching: true, autocompletion: true }} aria-label="Shared classroom source code" /></div><aside className="space-y-3 border-t border-slate-700 p-3 xl:border-l xl:border-t-0"><label className="block text-xs font-semibold text-slate-300">Input<textarea disabled={!editable} value={state.stdin} onChange={(event) => update({ stdin: event.target.value })} rows={4} className="mt-1.5 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-xs text-slate-100" /></label><div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-300">Execution output</span><span className="text-[10px] text-slate-500">{state.status}</span></div><pre className="max-h-60 min-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">{[state.stdout, state.stderr && `\n[stderr]\n${state.stderr}`, state.diagnostics && `\n[diagnostics]\n${state.diagnostics}`].filter(Boolean).join('') || 'Run the shared program to show output.'}</pre>{!editable && <p className="text-[11px] text-slate-500">Read only · teacher controls the shared program.</p>}</aside></div>
  </section>;
};
const aiActions = [['explain', 'Explain Code'], ['debug', 'Debug'], ['optimize', 'Optimize'], ['teach', 'Teach'], ['tests', 'Generate tests'], ['complexity', 'Complexity'], ['hints', 'Hints']] as const;
const freshProject = (language: CodingLanguage, userId: string) => codingLabService.createProject(language, userId, 'Untitled program', codingStarterCode[language]);
const labels: Record<CodingExecutionStatus, string> = { INITIALIZING: 'Preparing runtime', READY: 'Ready', COMPILING: 'Compiling', RUNNING: 'Running', WAITING_FOR_INPUT: 'Waiting for input', COMPLETED: 'Completed', COMPILE_ERROR: 'Compile error', RUNTIME_ERROR: 'Runtime error', TIMEOUT: 'Timed out', MEMORY_LIMIT: 'Memory limit', CANCELLED: 'Stopped', UNAVAILABLE: 'Unavailable' };

export const CodingLab: React.FC<Props> = ({ userId, displayName }) => {
  const [project, setProject] = useState<CodingProject>(() => freshProject('python', userId));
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
  const [panel, setPanel] = useState<'practice' | 'tests' | 'history'>('practice');
  const [practiceId, setPracticeId] = useState(codingPracticeProblems[0].id);
  const [aiAction, setAiAction] = useState<(typeof aiActions)[number][0]>('explain');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const [copied, setCopied] = useState(false);
  const language = project.language;
  const guest = userId === 'guest';
  const practice = useMemo(() => codingPracticeProblems.find((item) => item.id === practiceId) || codingPracticeProblems[0], [practiceId]);
  const languageExtension = useMemo(() => language === 'python' ? python() : cpp(), [language]);
  const output = [stdout, stderr ? `\n[stderr]\n${stderr}` : '', result?.diagnostics ? `\n[diagnostics]\n${result.diagnostics}` : ''].filter(Boolean).join('');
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

  const updateLanguage = (value: CodingLanguage) => { setProject((current) => ({ ...current, language: value })); setResult(null); setStdout(''); setStderr(''); setTestResults([]); setAiAnswer(''); };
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
  const run = async (stdin = project.stdin): Promise<CodingResult | null> => {
    if (runLock.current) return null;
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
      learningIntelligence.recordEvent({ studentId: userId, eventType: 'coding_attempt', module: 'coding', relatedResourceId: project.id, idempotencyKey: `coding-attempt:${project.id}:${crypto.randomUUID()}`, metadata: { language, status: done.status, durationMs: done.durationMs } });
      try { await codingLabService.addSubmission(userId, project.id, language, done); await refresh(project.id); }
      catch (cause: any) { setError(cause?.message || 'Execution worked, but its history could not be saved.'); }
      return done;
    } catch (cause: any) {
      const message = String(cause?.message || '');
      if (/already running|just submitted/i.test(message)) return null;
      const cancelled = message.toLowerCase().includes('stopped');
      setStatus(cancelled ? 'CANCELLED' : 'UNAVAILABLE'); setStatusMessage(cancelled ? 'Execution stopped.' : 'The worker could not complete execution.');
      if (!cancelled) setError(cause?.message || 'The worker failed.');
      return null;
    } finally { runLock.current = false; setIsRunning(false); setProgress(null); }
  };
  const stop = () => { codingExecutionService.stop(); setStatus('CANCELLED'); setStatusMessage('Worker terminated.'); setIsRunning(false); };
  const runChecks = async (cases: CodingTestCase[]) => {
    if (isRunning || !cases.length) return;
    const checked: TestResult[] = [];
    for (const item of cases) {
      const done = await run(item.stdin);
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
  const askAi = async () => {
    if (!project.source_code.trim()) return;
    setAiBusy(true); setAiAnswer(''); setError('');
    const diagnostics = aiAction === 'debug' ? `Latest execution status: ${result?.status || status}.\nCompiler/runtime diagnostics: ${result?.diagnostics || stderr || '(none)'}.\nstdout: ${stdout || '(empty)'}.\nstderr: ${stderr || '(empty)'}.` : '';
    const request = { action: aiAction, language: project.language, source: project.source_code, question: diagnostics, execution: result ? { status: result.status, stdout: result.stdout, stderr: result.stderr, diagnostics: result.diagnostics, durationMs: result.durationMs, provider: result.provider, exitCode: result.exitCode } : null };
    const prompt = `You are NEXORA's coding mentor. Answer the selected action accurately and concisely using clear Markdown. Use fenced code for code. Never claim code ran unless the execution record proves it.\n\nACTION: ${request.action}\nLANGUAGE: ${request.language}\nQUESTION / DIAGNOSTICS: ${request.question || '(none)'}\nLATEST EXECUTION: ${request.execution ? JSON.stringify(request.execution) : '(none)'}\nSOURCE:\n\`\`\`${request.language}\n${request.source}\n\`\`\``;
    try {
      let answer = '';
      await apiService.openRouterChatStream({ messages: [{ role: 'user', content: prompt }], maxTokens: 1800, temperature: 0.4, onToken: (delta) => { answer += delta; setAiAnswer(answer); } });
    }
    catch (cause: any) { setError(cause?.message || 'Coding AI is unavailable.'); }
    finally { setAiBusy(false); }
  };
  const download = () => {
    const anchor = document.createElement('a'); anchor.href = URL.createObjectURL(new Blob([project.source_code], { type: 'text/plain;charset=utf-8' }));
    anchor.download = `main.${language === 'cpp' ? 'cpp' : language}`; anchor.click(); URL.revokeObjectURL(anchor.href);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { setError('Clipboard access is unavailable in this browser.'); } };
  const practiceClick = () => { setProject((current) => ({ ...current, stdin: practice.stdin })); void runChecks([{ id: practice.id, name: practice.title, stdin: practice.stdin, expectedOutput: practice.expected }]); };
  const containerClass = fullscreen ? 'fixed inset-0 z-[90] overflow-y-auto bg-slate-950 p-3 sm:p-5' : 'space-y-5';
  const editorHeight = fullscreen ? 'min(67vh,720px)' : 'min(55vh,540px)';

  return (
    <section className={containerClass} aria-label="NEXORA Coding Lab">
      <header className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 p-5 shadow-xl sm:p-7">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-2xl"><span className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-500/20 bg-cyan-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-cyan-300"><Braces className="h-3.5 w-3.5" /> Developer Studio</span><h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">Coding Lab</h1><p className="mt-2 text-sm leading-relaxed text-slate-400">Write, compile, and practice C, C++ and Python in your browser. Code runs in a WebAssembly worker and is not sent to an execution server.</p></div>
          <div className="flex flex-wrap gap-2"><button onClick={() => createNew()} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200"><FilePlus2 className="h-4 w-4" /> New</button><button onClick={() => void duplicate()} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200"><Copy className="h-4 w-4" /> Duplicate</button><button onClick={() => void remove()} className="inline-flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-950/20 px-3 py-2 text-xs font-semibold text-rose-300"><Trash2 className="h-4 w-4" /> Delete</button></div>
        </div>
        <div className="mt-6 grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Project name<input value={project.title} maxLength={100} onChange={(event) => setProject((current) => ({ ...current, title: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-semibold text-white outline-none focus:border-cyan-500" /></label>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Saved projects<select value={projects.some((item) => item.id === project.id) ? project.id : ''} onChange={(event) => openSaved(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-cyan-500"><option value="">Choose a saved project…</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.language.toUpperCase()}</option>)}</select></label>
        </div>
      <p className="mt-2 text-[11px] text-slate-500">{guest ? 'Guest projects stay in this browser. Sign in with Google to sync private projects when cloud project storage is available.' : `Private projects belong to your signed-in account${displayName ? `, ${displayName}` : ''}; they sync to cloud storage when available and otherwise stay in this browser.`}{savedAt && <span className="ml-2 text-emerald-400">Saved {savedAt}</span>}</p>
      </header>
      <div className={`grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(350px,.8fr)]`}>
        <div className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/80 px-3 py-2.5"><div className="flex items-center gap-2"><select value={language} onChange={(event) => updateLanguage(event.target.value as CodingLanguage)} aria-label="Programming language" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-cyan-200"><option value="c">C · C11</option><option value="cpp">C++ · C++17</option><option value="python">Python · CPython</option></select><span className="hidden text-[10px] text-slate-500 sm:inline">{language === 'python' ? 'Pyodide' : 'Clang 22'} · WebAssembly</span></div>
            <div className="flex items-center gap-2"><button disabled={isRunning} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px] font-semibold text-slate-300 disabled:opacity-50"><Save className="h-3.5 w-3.5" />{saving ? 'Saving…' : 'Save'}</button><button disabled={isRunning} onClick={() => { if (window.confirm('Reset this editor to its starter example?')) { setProject((current) => ({ ...current, source_code: codingStarterCode[language], stdin: '' })); setResult(null); setStdout(''); setStderr(''); } }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px] text-slate-300 disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" /> Reset</button><button onClick={download} title="Download source" className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-slate-400"><Download className="h-4 w-4" /></button><button onClick={() => setFullscreen((value) => !value)} title="Toggle full screen" className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-slate-400"><Maximize2 className="h-4 w-4" /></button></div></div>
            <div onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !isRunning) { event.preventDefault(); void run(); } }}><CodeMirror value={project.source_code} height={editorHeight} theme={oneDark} extensions={[languageExtension]} onChange={(value) => setProject((current) => ({ ...current, source_code: value }))} basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, bracketMatching: true, autocompletion: true }} aria-label={`${language} editor`} /></div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/70 px-3 py-2.5"><span className="flex items-center gap-2 text-[10px] text-slate-500"><i className={`h-2 w-2 rounded-full ${isRunning ? 'animate-pulse bg-amber-400' : status === 'COMPLETED' ? 'bg-emerald-400' : status.includes('ERROR') || status === 'TIMEOUT' ? 'bg-rose-400' : 'bg-slate-600'}`} />{statusMessage}</span><div className="flex gap-2">{isRunning && <button onClick={stop} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-bold text-rose-300"><Square className="h-3.5 w-3.5 fill-current" /> Stop</button>}<button disabled={isRunning} onClick={() => void run()} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50"><Play className="h-4 w-4 fill-current" /> Run <kbd className="hidden rounded bg-black/10 px-1.5 py-0.5 text-[9px] sm:inline">Ctrl ↵</kbd></button></div></div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <label className="block rounded-2xl border border-slate-800 bg-slate-900/70 p-3"><span className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Program input · stdin</span><textarea value={project.stdin} onChange={(event) => setProject((current) => ({ ...current, stdin: event.target.value }))} spellCheck={false} rows={5} placeholder={'Input passed to scanf, cin, or input()…\nExample: 5\n1 2 3 4 5'} className="w-full resize-y rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-200 outline-none placeholder:text-slate-600 focus:border-cyan-500" /></label>
            <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-950 p-3"><div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Output terminal</span><button onClick={() => void copy()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-slate-500 hover:text-white">{copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}{copied ? 'Copied' : 'Copy'}</button></div><pre aria-live="polite" className="mt-2 min-h-32 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-black/40 p-3 font-mono text-xs leading-5 text-slate-200">{output || (isRunning ? 'Program is starting…' : 'Program output will appear here.')}{result?.outputTruncated ? '\n[Output truncated at 32 KB.]' : ''}</pre><div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500"><b className={status === 'COMPLETED' ? 'text-emerald-400' : status.includes('ERROR') || status === 'TIMEOUT' ? 'text-rose-400' : ''}>{labels[status]}</b>{result && <><span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />Program: {result.durationMs} ms</span>{result.totalMs !== undefined && <span>Total: {result.totalMs} ms</span>}{result.compileMs !== undefined && <span>Compile: {result.compileMs} ms</span>}{result.runMs !== undefined && <span>Run: {result.runMs} ms</span>}<span>{result.provider}</span><span>Memory unavailable in browser</span></>}</div></div>
          </div>
          {progress !== null && <div className="rounded-xl border border-cyan-500/20 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-200"><div className="flex justify-between"><span>First-use compiler download</span><span>{Math.round(progress * 100)}%</span></div><div className="mt-2 h-1.5 rounded-full bg-slate-800"><div className="h-1.5 rounded-full bg-cyan-400" style={{ width: `${progress * 100}%` }} /></div></div>}
        </div>
        <aside className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80"><nav className="flex border-b border-slate-800">{(['practice', 'tests', 'history'] as const).map((value) => <button key={value} onClick={() => setPanel(value)} className={`flex-1 px-3 py-3 text-[11px] font-bold capitalize ${panel === value ? 'border-b-2 border-cyan-400 text-cyan-300' : 'text-slate-500 hover:text-white'}`}>{value === 'tests' ? 'Test cases' : value === 'history' ? 'Submissions' : 'Practice'}</button>)}</nav>
            {panel === 'practice' && <div className="space-y-3 p-4"><label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">University practice<select value={practiceId} onChange={(event) => setPracticeId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-slate-100">{codingPracticeProblems.map((item) => <option key={item.id} value={item.id}>{item.difficulty} · {item.title}</option>)}</select></label><div className="rounded-xl border border-slate-800 bg-slate-950 p-3"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold text-white">{practice.title}</h2><span className="rounded-full bg-cyan-500/10 px-2 py-1 text-[9px] font-bold text-cyan-300">{practice.topic}</span></div><p className="mt-2 text-xs leading-relaxed text-slate-400">{practice.description}</p><button onClick={() => setProject((current) => ({ ...current, stdin: practice.stdin }))} className="mt-3 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[10px] text-slate-300">Load sample input</button></div><div className="rounded-xl border border-slate-800 bg-slate-950 p-3"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Visible sample output</span><pre className="mt-2 whitespace-pre-wrap font-mono text-xs text-emerald-300">{practice.expected}</pre><p className="mt-2 text-[10px] text-amber-300/80">These browser-run checks are visible to students; they are not secret judge cases.</p></div><button disabled={isRunning} onClick={practiceClick} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs font-bold text-emerald-300 disabled:opacity-50"><FlaskConical className="h-4 w-4" /> Run sample check</button>{testResults.map((item) => <div key={item.id} className={`rounded-xl border p-2.5 text-xs ${item.passed ? 'border-emerald-500/20 bg-emerald-950/20 text-emerald-300' : 'border-rose-500/20 bg-rose-950/20 text-rose-300'}`}><div className="flex justify-between font-semibold"><span>{item.name}</span><span>{item.passed ? 'Passed' : labels[item.status as CodingExecutionStatus] || 'Failed'}</span></div>{!item.passed && <details className="mt-2 text-[10px]"><summary className="cursor-pointer">Show expected / actual</summary><pre className="mt-1 whitespace-pre-wrap">Expected: {item.expected}{'\n'}Actual: {item.actual}</pre></details>}</div>)}</div>}
            {panel === 'tests' && <div className="space-y-3 p-4"><p className="text-xs leading-relaxed text-slate-400">Add visible stdin and stdout checks for the current source.</p><label className="block text-[10px] text-slate-500">Case name<input value={testName} onChange={(event) => setTestName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white" /></label><label className="block text-[10px] text-slate-500">Expected output<textarea value={testExpected} onChange={(event) => setTestExpected(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 font-mono text-xs text-emerald-200" /></label><button onClick={addTest} className="w-full rounded-lg border border-slate-700 py-2 text-xs font-semibold text-slate-300">Add current stdin as a test</button>{project.test_cases.map((item) => <div key={item.id} className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5"><div className="min-w-0 flex-1"><b className="text-xs text-slate-200">{item.name}</b><pre className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap text-[10px] text-slate-500">stdin: {item.stdin || '(empty)'}{'\n'}expected: {item.expectedOutput}</pre></div><button aria-label={`Remove ${item.name}`} onClick={() => setProject((current) => ({ ...current, test_cases: current.test_cases.filter((test) => test.id !== item.id) }))} className="p-1 text-slate-600 hover:text-rose-300"><X className="h-4 w-4" /></button></div>)}<button disabled={isRunning || !project.test_cases.length} onClick={() => void runChecks(project.test_cases)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500/10 px-3 py-2.5 text-xs font-bold text-cyan-300 disabled:opacity-40"><FlaskConical className="h-4 w-4" /> Run {project.test_cases.length} case{project.test_cases.length === 1 ? '' : 's'}</button></div>}
            {panel === 'history' && <div className="max-h-[470px] space-y-2 overflow-y-auto p-3">{submissions.length === 0 && <p className="p-3 text-xs text-slate-500">No submissions yet. Run code to save a result.</p>}{submissions.map((item) => <button key={item.id} onClick={() => { setStatus(item.status); setResult({ status: item.status, stdout: item.stdout, stderr: item.stderr, diagnostics: item.diagnostics, durationMs: item.duration_ms, provider: item.provider, exitCode: item.exit_code, outputTruncated: false }); setStdout(item.stdout); setStderr(item.stderr); }} className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-left"><span className={`text-[10px] font-bold ${item.status === 'COMPLETED' ? 'text-emerald-400' : 'text-rose-300'}`}>{labels[item.status]}</span><span className="ml-2 text-[10px] text-slate-500">{new Date(item.created_at).toLocaleString()}</span><span className="mt-1 block truncate font-mono text-[10px] text-slate-400">{item.stdout || item.diagnostics || item.stderr || 'No output'}</span></button>)}</div>}
          </div>
          <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-950/35 to-slate-950 p-4"><div className="flex items-center gap-2 text-xs font-bold text-cyan-200"><Bot className="h-4 w-4" /> Ask NEXORA AI</div><p className="mt-1 text-[10px] leading-relaxed text-slate-500">Uses NEXORA's server-side AI routing. Suggestions are not compiled automatically.</p><div className="mt-3 grid grid-cols-2 gap-2"><select value={aiAction} onChange={(event) => setAiAction(event.target.value as typeof aiAction)} className="col-span-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-200">{aiActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><button disabled={aiBusy || !project.source_code.trim()} onClick={() => void askAi()} className="col-span-2 rounded-lg bg-cyan-500/15 px-3 py-2 text-xs font-bold text-cyan-200 disabled:opacity-40">{aiBusy ? 'Thinking…' : `Ask AI to ${aiActions.find(([value]) => value === aiAction)?.[1].toLowerCase()}`}</button></div>{aiAnswer && <><div className="mt-3 max-h-72 overflow-y-auto overflow-x-hidden rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs leading-relaxed text-slate-300"><StudyNoteRenderer content={aiAnswer} /></div><MaterialSavePanel key={`${project.id}_${aiAction}_${aiAnswer.length}`} idempotencyKey={`coding_${project.id}_${aiAction}_${aiAnswer.length}`} title={`${project.title} — ${aiActions.find(([value]) => value === aiAction)?.[1] || 'AI help'}`} category="Coding" subject={language.toUpperCase()} description={`Coding Lab ${aiAction} help for ${project.title}.`} fileName={`${project.title.replace(/[^a-z0-9-_]+/gi, '_')}_${language}.md`} mimeType="text/markdown" content={`# ${project.title}\n\n## ${language} source\n\n\`\`\`${language}\n${project.source_code}\n\`\`\`\n\n## AI ${aiAction}\n\n${aiAnswer}\n\n## Latest execution output\n\n\`\`\`text\n${output || 'No execution result attached.'}\n\`\`\``} /></>}</div>
        </aside>
      </div>
      <div className="grid gap-3 md:grid-cols-3"><p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[10px] leading-relaxed text-slate-400"><b className="text-cyan-300">Private by design.</b> Programs run in your browser and are not sent to an execution server. Projects and run history sync to your account when cloud storage is available; otherwise they stay in this browser.</p><p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[10px] leading-relaxed text-slate-400"><b className="text-cyan-300">Browser sandbox limits.</b> WebAssembly workers can be stopped, but they are not the same as a hardened remote judge. Keep your browser updated.</p><p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[10px] leading-relaxed text-slate-400"><b className="text-cyan-300">Compatibility.</b> Python uses the standard library by default. WASI limits native OS calls, networking, threads, and some libraries. Browser memory use is not available.</p></div>
      {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/20 bg-rose-950/30 px-4 py-3 text-xs text-rose-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X className="h-4 w-4" /></button></div>}
      {fullscreen && <button onClick={() => setFullscreen(false)} className="fixed bottom-5 right-5 z-[95] inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-bold text-white shadow-xl"><X className="h-4 w-4" /> Exit full screen</button>}
    </section>
  );
};
