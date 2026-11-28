import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Bookmark,
  BookmarkCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  HelpCircle,
  Loader2,
  Bot,
  Sparkles,
  X,
  ChevronLeft,
  ChevronRight,
  Eye,
  Layers,
  BookOpen,
  AlertTriangle,
  CheckCircle2
} from 'lucide-react';
import {
  QBankTaxonomy,
  QBankQuestionPage,
  QBankQuestionDetail,
  QBankSubmission,
  QBankBookmark,
  QBankRecentItem,
  UserProfile
} from '../../types';
import { qbankService, QBANK_SOURCE } from '../../services/qbank';
import { apiService } from '../../services/api';
import { storageService } from '../../services/storage';
import { academicService } from '../../services/academic';

type BankTab = 'browse' | 'bookmarks' | 'recent';
type AiAction = 'explain' | 'solve' | 'similar' | 'mcq' | 'notes' | 'flashcards' | null;

interface QuestionBankViewProps {
  profile: UserProfile;
  focusQuestionId?: number | null;
  onFocusConsumed?: () => void;
  onOpenStudyTool?: (sub: 'tutor' | 'notes' | 'flashcards' | 'mcq') => void;
}

const PAGE_SIZE = 20;

function supportsSolvedTracking(examTypeName?: string | null): boolean {
  return Boolean(examTypeName?.trim());
}

function questionToBookmark(q: QBankQuestionDetail | QBankQuestionPage['items'][number]): QBankBookmark {
  return qbankService.bookmarkToItem(q as any);
}

/** Extract "Course Code: XXX" style header from paper text when present. */
function extractCourseCode(text?: string | null): string | null {
  if (!text) return null;
  const m = /Course\s*Code\s*:\s*([A-Za-z]{2,4}\s?\d{3}(?:\/[A-Za-z]{2,5})?)/i.exec(text);
  return m ? m[1].replace(/\s+/g, ' ').toUpperCase() : null;
}

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({ profile, focusQuestionId, onFocusConsumed, onOpenStudyTool }) => {
  const userId = profile?.id;

  const [tab, setTab] = useState<BankTab>('browse');
  const [taxonomy, setTaxonomy] = useState<QBankTaxonomy | null>(null);
  const [taxLoading, setTaxLoading] = useState(true);
  const [taxError, setTaxError] = useState<string | null>(null);

  // Filters
  const [departmentId, setDepartmentId] = useState<number | ''>('');
  const [courseId, setCourseId] = useState<number | ''>('');
  const [semesterId, setSemesterId] = useState<number | ''>('');
  const [examTypeId, setExamTypeId] = useState<number | ''>('');
  const [sort, setSort] = useState<'newest' | 'popular' | 'az'>('newest');
  const [courseSearch, setCourseSearch] = useState('');
  const [groupByCourse, setGroupByCourse] = useState(true);

  // Results
  const [page, setPage] = useState<QBankQuestionPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detail
  const [detail, setDetail] = useState<QBankQuestionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeSubmission, setActiveSubmission] = useState<QBankSubmission | null>(null);
  const [showPdfView, setShowPdfView] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);

  // Personal lists
  const [bookmarks, setBookmarks] = useState<QBankBookmark[]>([]);
  const [recents, setRecents] = useState<QBankRecentItem[]>([]);
  const [solvedIds, setSolvedIds] = useState<Set<number>>(new Set());
  const [savingSolvedIds, setSavingSolvedIds] = useState<Set<number>>(new Set());
  const [solveError, setSolveError] = useState<string | null>(null);

  // AI panel
  const [aiAction, setAiAction] = useState<AiAction>(null);
  const [aiOutput, setAiOutput] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCards, setAiCards] = useState<any[] | null>(null);

  useEffect(() => {
    setBookmarks(qbankService.getBookmarks(userId));
    setRecents(qbankService.getRecents(userId));
    setSolvedIds(new Set(academicService.getSolvedRecords(userId).filter((r) => r.solved).map((r) => r.questionId)));
    let active = true;
    const refreshSolved = () => {
      void academicService.loadSolvedRecords(userId).then((records) => {
        if (active) setSolvedIds(new Set(records.filter((record) => record.solved).map((record) => record.questionId)));
      }).catch((error: any) => { if (active) setSolveError(error?.message || 'Could not load saved completion records.'); });
    };
    refreshSolved();
    const stopRealtime = academicService.subscribeToProgress(userId, refreshSolved);
    window.addEventListener('storage', refreshSolved);
    window.addEventListener('nexora:academic-progress-changed', refreshSolved);
    return () => {
      active = false;
      stopRealtime();
      window.removeEventListener('storage', refreshSolved);
      window.removeEventListener('nexora:academic-progress-changed', refreshSolved);
    };
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    setTaxLoading(true);
    qbankService
      .getTaxonomy()
      .then((t) => {
        if (cancelled) return;
        setTaxonomy(t);
        setTaxError(null);
      })
      .catch((e) => {
        if (!cancelled) setTaxError(e?.message || 'Could not reach the question bank');
      })
      .finally(() => !cancelled && setTaxLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const loadQuestions = useCallback(async (p = 1) => {
    setLoading(true);
    setError(null);
    try {
      const data = await qbankService.getQuestions({
        departmentId: departmentId || undefined,
        courseId: courseId || undefined,
        semesterId: semesterId || undefined,
        examTypeId: examTypeId || undefined,
        sort,
        page: p,
        pageSize: PAGE_SIZE
      });
      setPage(data);
    } catch (e: any) {
      setError(e?.message || 'Failed to load questions');
      setPage(null);
    } finally {
      setLoading(false);
    }
  }, [departmentId, courseId, semesterId, examTypeId, sort]);

  useEffect(() => {
    if (tab === 'browse') loadQuestions(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, departmentId, courseId, semesterId, examTypeId, sort]);

  const coursesForDept = useMemo(() => {
    if (!taxonomy) return [];
    return taxonomy.courses
      .filter((c) => !departmentId || c.departmentId === departmentId)
      .filter((c) => {
        if (!courseSearch.trim()) return true;
        return c.name.toLowerCase().includes(courseSearch.trim().toLowerCase());
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [taxonomy, departmentId, courseSearch]);

  // Deep-link: open a specific question when navigated from the dashboard
  useEffect(() => {
    if (focusQuestionId) {
      openQuestion(focusQuestionId);
      onFocusConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusQuestionId]);

  const openQuestion = async (id: number) => {
    setDetailLoading(true);
    setAiOutput(null);
    setAiCards(null);
    setAiAction(null);
    setAiError(null);
    try {
      const q = await qbankService.getQuestion(id);
      setDetail(q);
      setActiveSubmission(q.submissions.find((s) => s.status === 'published') || q.submissions[0] || null);
      setShowPdfView(false);
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
      setPdfBlobUrl(null);
      qbankService.addRecent(questionToBookmark(q), userId);
      setRecents(qbankService.getRecents(userId));
    } catch (e: any) {
      setError(e?.message || 'Failed to open question');
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleSolved = async (q: QBankQuestionPage['items'][number] | QBankQuestionDetail) => {
    if (!supportsSolvedTracking(q.examType?.name)) return;
    const nowSolved = !solvedIds.has(q.id);
    setSolveError(null);
    setSavingSolvedIds((prev) => new Set(prev).add(q.id));
    setSolvedIds((prev) => {
      const next = new Set(prev);
      if (nowSolved) next.add(q.id);
      else next.delete(q.id);
      return next;
    });
    try {
      await academicService.setSolved(q, nowSolved, userId);
    } catch (error: any) {
      // rollback
      setSolvedIds((prev) => {
        const next = new Set(prev);
        if (nowSolved) next.delete(q.id);
        else next.add(q.id);
        return next;
      });
      setSolveError(error?.message || 'The completion mark could not be saved. Try again.');
    } finally {
      setSavingSolvedIds((prev) => { const next = new Set(prev); next.delete(q.id); return next; });
    }
  };

  const toggleBookmark = (q: QBankQuestionDetail | QBankQuestionPage['items'][number]) => {
    const item = questionToBookmark(q);
    const nowBookmarked = qbankService.toggleBookmark(item, userId);
    setBookmarks(qbankService.getBookmarks(userId));
    if (detail && detail.id === item.id) {
      // reflect state via bookmarks list check in render
    }
    void nowBookmarked;
  };

  const isBm = (id: number) => bookmarks.some((b) => b.id === id);

  // Load the paper as a blob so the iframe preview isn't blocked by the
  // attachment content-disposition on the download proxy.
  useEffect(() => {
    if (!showPdfView || !activeSubmission?.id) return;
    let cancelled = false;
    setPdfLoading(true);
    fetch(qbankService.paperFileUrl(activeSubmission.id, activeSubmission.fileUrl))
      .then((r) => {
        if (!r.ok) throw new Error(`PDF fetch failed (${r.status})`);
        return r.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
        setPdfBlobUrl(URL.createObjectURL(blob));
      })
      .catch(() => {
        if (!cancelled) setPdfBlobUrl(null);
      })
      .finally(() => !cancelled && setPdfLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPdfView, activeSubmission?.id]);

  // ---------- AI actions ----------
  const paperContext = useMemo(() => {
    if (!detail || !activeSubmission?.text) return '';
    return activeSubmission.text.slice(0, 14000);
  }, [detail, activeSubmission]);

  const runAi = async (action: Exclude<AiAction, null>) => {
    if (!detail) return;
    setAiAction(action);
    setAiLoading(true);
    setAiError(null);
    setAiOutput(null);
    setAiCards(null);
    try {
      const courseName = detail.course?.name || 'this course';
      const meta = `${detail.examType?.name || 'Exam'} · ${detail.semester?.name || ''} · ${detail.department?.name || ''}`;
      const code = extractCourseCode(activeSubmission?.text);
      const subject = `${courseName}${code ? ` (${code})` : ''} — DIU ${detail.department?.shortName || ''}`;

      if (action === 'mcq') {
        const cards = await apiService.generateMcqs({
          subject,
          topic: courseName,
          difficulty: 'medium',
          count: 5,
          sourceText: paperContext || undefined,
          questionTypes: ['single']
        });
        setAiCards(cards);
      } else if (action === 'notes') {
        const notes = await apiService.generateNotes({
          subject,
          topic: `${courseName} — key concepts from ${meta} paper`,
          format: 'revision',
          sourceText: paperContext || undefined
        });
        setAiOutput(notes);
      } else if (action === 'flashcards') {
        const cards = await apiService.generateFlashcards({
          subject,
          topic: courseName,
          count: 8,
          sourceText: paperContext || undefined,
          deckName: `DIU ${detail.semester?.name || ''} ${courseName}`
        });
        setAiCards(cards);
      } else {
        const prompts: Record<string, string> = {
          explain: `Explain this ${meta} examination question from ${courseName} clearly and concisely. Break down what each part is asking, define key terms, and outline the approach a student should take.`,
          solve: `Solve this ${meta} examination question from ${courseName} step by step with full working, formulas, and a final answer.`,
          similar: `Based on this ${meta} ${courseName} question, generate 3 similar practice questions at the same difficulty level, each with a brief hint. These are AI-generated practice questions, NOT official DIU exam papers.`
        };
        const res = await apiService.askAiTutor({
          subject,
          question: `${prompts[action]}\n\n--- EXAM PAPER TEXT (official DIU question) ---\n${paperContext || '(paper text unavailable — answer conceptually based on the course and exam metadata)'}\n\nRemember: the paper text above is an official DIU examination paper. Your answer is AI-generated study help.`
          ,
          mode: action === 'solve' ? 'step-by-step' : 'explanation'
        });
        setAiOutput(res.text);
      }
    } catch (e: any) {
      setAiError(e?.message || 'AI request failed');
    } finally {
      setAiLoading(false);
    }
  };

  const saveAiNotes = async () => {
    if (!aiOutput || !detail) return;
    const note = {
      id: `note_qb_${Date.now()}`,
      title: `AI Revision — ${detail.course?.name} (${detail.semester?.name} ${detail.examType?.name})`,
      subject: detail.course?.name || 'DIU',
      topic: extractCourseCode(activeSubmission?.text) || detail.course?.name || 'Question Bank',
      format: 'revision' as const,
      content: `> AI-generated study notes based on an official DIU ${detail.examType?.name} paper (${detail.semester?.name}). Not an official document.\n\n${aiOutput}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    const notes = storageService.getNotes();
    notes.unshift(note);
    storageService.saveNotes(notes);
    alert('Saved to your NEXORA notes workspace.');
  };

  const saveAiFlashcards = async () => {
    if (!aiCards || !detail) return;
    const cards = aiCards.map((c: any, i: number) => ({
      id: `fc_qb_${Date.now()}_${i}`,
      subject: detail.course?.name || 'DIU',
      topic: detail.course?.name || 'Question Bank',
      front: c.front || c.question || '',
      back: c.back || c.explanation || '',
      difficulty: c.difficulty || 'medium',
      status: 'new' as const,
      repetitions: 0,
      deckName: `DIU ${detail.semester?.name || ''} — ${detail.course?.name || ''}`
    }));
    const existing = storageService.getFlashcards();
    storageService.saveFlashcards([...cards, ...existing]);
    alert(`Saved ${cards.length} AI-generated flashcards to your deck.`);
  };

  // ---------- Render helpers ----------
  const groupedItems = useMemo(() => {
    if (!page?.items) return [];
    if (!groupByCourse) return [{ key: 'all', label: '', items: page.items }];
    const map = new Map<string, typeof page.items>();
    for (const item of page.items) {
      const key = `${item.course.name}__${item.semester.name}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return Array.from(map.entries()).map(([key, items]) => {
      const [course, semester] = key.split('__');
      return { key, label: `${course} · ${semester}`, items };
    });
  }, [page, groupByCourse]);

  const renderQuestionCard = (q: QBankQuestionPage['items'][number]) => (
    <div
      key={q.id}
      className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-cyan-500/40 transition-colors"
    >
      <div className="flex items-start justify-between gap-3">
        <button onClick={() => openQuestion(q.id)} className="text-left flex-1 min-w-0 cursor-pointer">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 text-[10px] font-mono font-bold uppercase">
              {q.examType.name}
            </span>
            <span className="text-[10px] font-mono text-slate-500">{q.semester.name}</span>
            <span className="text-[10px] font-mono text-slate-500">{q.department.shortName}</span>
          {solvedIds.has(q.id) && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-mono font-bold uppercase">Solved</span>
          )}
          </div>
          <h4 className="text-sm font-bold text-white leading-snug">{q.course.name}</h4>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {q.department.name} · {q.submissionCounts.published} paper{q.submissionCounts.published === 1 ? '' : 's'}
          </p>
        </button>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <label
            className="flex items-center gap-1.5 cursor-pointer select-none"
            title={!supportsSolvedTracking(q.examType?.name)
              ? 'This DIUQBank record has no exam type and cannot be marked.'
              : solvedIds.has(q.id) ? 'Mark as unsolved' : 'Mark paper as solved'}
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={solvedIds.has(q.id)}
              onChange={() => void toggleSolved(q)}
              aria-label={supportsSolvedTracking(q.examType?.name) ? 'Mark paper as solved' : 'Paper cannot be marked because exam type is missing'}
              disabled={savingSolvedIds.has(q.id) || !supportsSolvedTracking(q.examType?.name)}
              className="accent-emerald-500 w-3.5 h-3.5 cursor-pointer"
            />
            <span className="text-[9px] font-mono text-slate-500">{supportsSolvedTracking(q.examType?.name)
              ? savingSolvedIds.has(q.id) ? 'saving…' : solvedIds.has(q.id) ? (userId && userId !== 'guest' ? 'saved' : 'saved on device') : 'solved'
              : 'unavailable'}</span>
          </label>
          <button
            onClick={() => toggleBookmark(q)}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isBm(q.id) ? 'text-amber-400 bg-amber-500/10' : 'text-slate-500 hover:text-amber-300 hover:bg-slate-800'
            }`}
            title={isBm(q.id) ? 'Remove bookmark' : 'Bookmark'}
          >
            {isBm(q.id) ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
          </button>
          <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
            <Eye className="w-3 h-3" /> {q.viewCount}
          </span>
        </div>
      </div>
      <button
        onClick={() => openQuestion(q.id)}
        className="mt-2 text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer"
      >
        Open papers →
      </button>
    </div>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-400">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>DIU Question Bank</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-1">Past DIU Exam Papers</h2>
          <p className="text-xs text-slate-400 mt-1 max-w-xl">
            Real previous-year DIU examination papers via{' '}
            <a href={QBANK_SOURCE.url} target="_blank" rel="noreferrer" className="text-cyan-400 hover:underline">
              DIUQBank
            </a>{' '}
            (open source). AI explanations are generated study help — never official papers.
          </p>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold">
          {([
            { id: 'browse', label: 'Browse', icon: Search },
            { id: 'bookmarks', label: `Saved (${bookmarks.length})`, icon: Bookmark },
            { id: 'recent', label: `Recent (${recents.length})`, icon: Clock }
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  tab === t.id ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {taxError && (
        <div role="alert" className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <div>
            <p>{taxError}</p>
            <a href={QBANK_SOURCE.url} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-cyan-300 underline underline-offset-2">Open DIUQBank directly</a>
          </div>
        </div>
      )}

      {solveError && <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">{solveError}</div>}

      {tab === 'browse' && (
        <>
          {/* Filter bar */}
          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Department</label>
                <select
                  value={departmentId}
                  onChange={(e) => {
                    setDepartmentId(e.target.value ? Number(e.target.value) : '');
                    setCourseId('');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                >
                  <option value="">All departments</option>
                  {taxonomy?.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.shortName} — {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Course</label>
                <input
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder="Search course name…"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                />
                <select
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full mt-1.5 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                >
                  <option value="">All courses ({coursesForDept.length})</option>
                  {coursesForDept.slice(0, 200).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Semester</label>
                <select
                  value={semesterId}
                  onChange={(e) => setSemesterId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                >
                  <option value="">All semesters</option>
                  {taxonomy?.semesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Exam Type</label>
                <select
                  value={examTypeId}
                  onChange={(e) => setExamTypeId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                >
                  <option value="">All types</option>
                  {taxonomy?.examTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={groupByCourse} onChange={(e) => setGroupByCourse(e.target.checked)} className="accent-cyan-400" />
                  Group by course & semester
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-slate-500 uppercase">Sort</span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 focus:outline-none"
                >
                  <option value="newest">Newest</option>
                  <option value="popular">Most viewed</option>
                  <option value="az">A–Z</option>
                </select>
                {page && (
                  <span className="text-[11px] font-mono text-slate-500">
                    {page.total} questions
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Results */}
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="text-xs">Loading exam papers…</span>
            </div>
          ) : error ? (
            <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs text-center">
              {error}
            </div>
          ) : page && page.items.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs">
              <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
              No papers match these filters yet. Try widening the semester or department.
            </div>
          ) : (
            <div className="space-y-5">
              {groupedItems.map((group) => (
                <div key={group.key} className="space-y-2.5">
                  {group.label && (
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
                      <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{group.label}</span>
                      <span className="text-[10px] font-mono text-slate-500">({group.items.length})</span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {group.items.map(renderQuestionCard)}
                  </div>
                </div>
              ))}

              {/* Pagination */}
              {page && page.total > PAGE_SIZE && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    disabled={page.page <= 1 || loading}
                    onClick={() => loadQuestions(page.page - 1)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <span className="text-[11px] font-mono text-slate-400">
                    Page {page.page} of {Math.ceil(page.total / PAGE_SIZE)}
                  </span>
                  <button
                    disabled={page.page * PAGE_SIZE >= page.total || loading}
                    onClick={() => loadQuestions(page.page + 1)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'bookmarks' && (
        <div className="space-y-3">
          {bookmarks.length === 0 ? (
            <EmptyState text="No saved questions yet. Tap the bookmark icon on any question to save it here." />
          ) : (
            bookmarks.map((b) => (
              <button
                key={b.id}
                onClick={() => openQuestion(b.id)}
                className="w-full text-left p-4 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-amber-500/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{b.courseName}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {b.examTypeName} · {b.semesterName} · {b.departmentName}
                    </div>
                  </div>
                  <BookmarkCheck className="w-4 h-4 text-amber-400 shrink-0" />
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {tab === 'recent' && (
        <div className="space-y-3">
          {recents.length === 0 ? (
            <EmptyState text="Questions you open will appear here for quick access." />
          ) : (
            <>
              <div className="flex justify-end">
                <button
                  onClick={() => {
                    qbankService.clearRecents(userId);
                    setRecents([]);
                  }}
                  className="text-[11px] text-slate-500 hover:text-red-400 cursor-pointer"
                >
                  Clear history
                </button>
              </div>
              {recents.map((r) => (
                <button
                  key={r.id}
                  onClick={() => openQuestion(r.id)}
                  className="w-full text-left p-4 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-cyan-500/40 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-bold text-white">{r.courseName}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {r.examTypeName} · {r.semesterName} · viewed {new Date(r.viewedAt).toLocaleDateString()}
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* Question detail modal */}
      {(detailLoading || detail) && (
        createPortal(<div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="w-full sm:max-w-3xl h-[94dvh] sm:h-auto sm:max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            {/* Modal header */}
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 text-[10px] font-mono font-bold uppercase">
                    Official DIU {detail?.examType?.name} Paper
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">{detail?.semester?.name}</span>
                </div>
                <h3 className="text-base sm:text-lg font-black text-white leading-snug">
                  {detail?.course?.name}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {detail?.department?.name} · {detail?.submissionCounts?.published} published paper{detail?.submissionCounts?.published === 1 ? '' : 's'} ·{' '}
                  {detail?.viewCount} views
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {detail && (
                  <button
                    onClick={() => toggleBookmark(detail)}
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
                      isBm(detail.id) ? 'text-amber-400 bg-amber-500/10' : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800'
                    }`}
                    title="Bookmark"
                  >
                    {isBm(detail.id) ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                  </button>
                )}
                <button
                  onClick={() => { setDetail(null); setDetailLoading(false); }}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {detailLoading || !detail ? (
              <div className="py-20 flex flex-col items-center gap-3 text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                <span className="text-xs">Loading paper…</span>
              </div>
            ) : (
              <>
                {/* Paper selector */}
                {detail.submissions.length > 1 && (
                  <div className="px-4 sm:px-5 pt-3 flex gap-2 overflow-x-auto scrollbar-none">
                    {detail.submissions
                      .filter((s) => s.status === 'published')
                      .map((s, i) => (
                        <button
                          key={s.id}
                          onClick={() => { setActiveSubmission(s); setShowPdfView(false); setAiOutput(null); setAiCards(null); }}
                          className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            activeSubmission?.id === s.id
                              ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                              : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                          }`}
                        >
                          Paper {i + 1}
                          {s.section ? ` · Sec ${s.section}` : ''}
                          {s.batch ? ` · Batch ${s.batch}` : ''}
                        </button>
                      ))}
                  </div>
                )}

                {/* Paper meta strip */}
                {activeSubmission && (
                  <div className="px-4 sm:px-5 pt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono text-slate-500">
                    {activeSubmission.uploader?.name && <span>Shared by {activeSubmission.uploader.name}</span>}
                    <span>{new Date(activeSubmission.createdAt).toLocaleDateString()}</span>
                    {activeSubmission.fileSize && <span>{Math.round(activeSubmission.fileSize / 1024)} KB</span>}
                    {activeSubmission.likeCount != null && <span>▲ {activeSubmission.likeCount}</span>}
                  </div>
                )}

                {/* Reader / PDF toggle */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                  {activeSubmission?.text ? (
                    <>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setShowPdfView(false)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${!showPdfView ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400 hover:text-white'}`}
                        >
                          Read text
                        </button>
                        <button
                          onClick={() => setShowPdfView(true)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer flex items-center gap-1 ${showPdfView ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400 hover:text-white'}`}
                        >
                          <FileText className="w-3 h-3" /> Original PDF
                        </button>
                        <a
                          href={qbankService.paperFileUrl(activeSubmission.id, activeSubmission.fileUrl)}
                          download
                          className="ml-auto px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> Download
                        </a>
                      </div>

                      {!showPdfView ? (
                        <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-4 sm:p-5">
                          <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-slate-200 max-h-[46vh] overflow-y-auto">
                            {activeSubmission.text}
                          </pre>
                        </div>
                      ) : pdfLoading ? (
                        <div className="h-[55vh] flex flex-col items-center justify-center gap-3 text-slate-400 bg-slate-950 rounded-2xl border border-slate-800">
                          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                          <span className="text-xs">Loading PDF preview…</span>
                        </div>
                      ) : pdfBlobUrl ? (
                        <div className="rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden">
                          <iframe
                            src={pdfBlobUrl}
                            title="DIU exam paper PDF"
                            className="w-full h-[55vh] bg-white"
                          />
                          <div className="p-3 flex items-center justify-between text-[11px] text-slate-400 border-t border-slate-800">
                            <span>Preview may be blocked by the browser — use Download if blank.</span>
                            <a
                              href={qbankService.paperFileUrl(activeSubmission.id, activeSubmission.fileUrl)}
                              download
                              className="text-cyan-400 hover:underline font-semibold flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" /> Save PDF
                            </a>
                          </div>
                        </div>
                      ) : (
                        <div className="h-[55vh] flex flex-col items-center justify-center gap-3 text-slate-400 bg-slate-950 rounded-2xl border border-slate-800">
                          <FileText className="w-8 h-8 text-slate-600" />
                          <p className="text-xs">PDF preview couldn't be loaded — download it instead.</p>
                          <a
                            href={qbankService.paperFileUrl(activeSubmission.id, activeSubmission.fileUrl)}
                            download
                            className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" /> Download PDF
                          </a>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="py-10 text-center space-y-3">
                      <FileText className="w-8 h-8 mx-auto text-slate-600" />
                      <p className="text-xs text-slate-400">Text extraction isn't available for this paper.</p>
                      {activeSubmission?.fileUrl && (
                        <a
                          href={qbankService.paperFileUrl(activeSubmission.id, activeSubmission.fileUrl)}
                          download
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Download PDF
                        </a>
                      )}
                    </div>
                  )}

                  {/* AI study tools */}
                  <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                      <Bot className="w-4 h-4 text-cyan-400" />
                      <span>AI Study Tools</span>
                      <span className="text-[10px] font-mono text-slate-500 font-normal">outputs are AI-generated, not official papers</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {([
                        { id: 'explain', label: 'Explain question', icon: HelpCircle },
                        { id: 'solve', label: 'Step-by-step solution', icon: CheckCircle2 },
                        { id: 'similar', label: 'Similar practice', icon: Layers },
                        { id: 'mcq', label: 'Generate MCQs', icon: Sparkles },
                        { id: 'notes', label: 'Revision notes', icon: FileText },
                        { id: 'flashcards', label: 'Flashcards', icon: Layers }
                      ] as const).map((a) => {
                        const Icon = a.icon;
                        return (
                          <button
                            key={a.id}
                            onClick={() => runAi(a.id)}
                            disabled={aiLoading}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                              aiAction === a.id
                                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                                : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-cyan-500/40 hover:text-white'
                            }`}
                          >
                            {aiLoading && aiAction === a.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Icon className="w-3 h-3" />}
                            {a.label}
                          </button>
                        );
                      })}
                    </div>

                    {aiError && <p className="text-[11px] text-red-400">{aiError}</p>}

                    {aiOutput && (
                      <div className="rounded-xl bg-slate-900 border border-cyan-500/20 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase text-cyan-400">AI-generated study help</span>
                          <div className="flex gap-2">
                            <button onClick={saveAiNotes} className="text-[10px] text-slate-400 hover:text-white cursor-pointer">Save to notes</button>
                            <button
                              onClick={() => {
                                const blob = new Blob([aiOutput || ''], { type: 'text/markdown' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `nexora-ai-notes-${detail?.course?.name?.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'question'}.md`;
                                a.click();
                                URL.revokeObjectURL(url);
                              }}
                              className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              Download .md
                            </button>
                            {onOpenStudyTool && (
                              <button onClick={() => onOpenStudyTool('tutor')} className="text-[10px] text-cyan-400 hover:underline cursor-pointer flex items-center gap-0.5">
                                Open AI Tutor <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-slate-200 max-h-72 overflow-y-auto">
                          {aiOutput}
                        </pre>
                      </div>
                    )}

                    {aiCards && aiCards.length > 0 && (
                      <div className="rounded-xl bg-slate-900 border border-cyan-500/20 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase text-cyan-400">
                            {aiAction === 'flashcards' ? 'AI-generated flashcards' : 'AI-generated MCQs'}
                          </span>
                          <button onClick={saveAiFlashcards} className="text-[10px] text-slate-400 hover:text-white cursor-pointer">
                            Save all to flashcards
                          </button>
                        </div>
                        <div className="space-y-2 max-h-72 overflow-y-auto">
                          {aiCards.slice(0, 10).map((c: any, i: number) => (
                            <div key={i} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px]">
                              <p className="text-slate-200 font-semibold">{c.front || c.question}</p>
                              <p className="text-slate-400 mt-1">{c.back || c.explanation || c.options?.join(' · ')}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>, document.body)
      )}
    </div>
  );
};

function EmptyState({ text }: { text: string }) {
  return (
    <div className="py-16 text-center text-slate-500 text-xs">
      <Bookmark className="w-8 h-8 mx-auto mb-2 opacity-40" />
      {text}
    </div>
  );
}
