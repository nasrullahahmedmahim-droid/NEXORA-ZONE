import React, { useState, useEffect } from 'react';
import { MCQQuestion, DocumentItem, ExamAttempt } from '../../types';
import { apiService } from '../../services/api';
import { documentService } from '../../services/documents';
import { storageService } from '../../services/storage';
import { DocumentSourcePicker } from './DocumentSourcePicker';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  RotateCcw,
  Award,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  BookOpen,
  Layers,
  History,
  TrendingUp,
  Target
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { learningIntelligence } from '../../services/learningIntelligence';
import { getStudyAiContext } from '../../services/studyAiContext';
import { MaterialSavePanel } from './MaterialSavePanel';
import { formatExamExport, studyMaterialFilename } from '../../services/studyMaterialExport';
import { StudyJobActivity, useStudyJobs } from '../../services/useStudyJobs';
import type { PersistentStudyJob } from '../../services/api';

export const McqPractice: React.FC = () => {
  const selectedSubject = 'Uploaded material';
  const [topic, setTopic] = useState<string>('');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [selectedDocId, setSelectedDocId] = useState<string>('');

  // Active Exam Session
  const [isStarted, setIsStarted] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [activeQuestions, setActiveQuestions] = useState<MCQQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [isAiGenerating, setIsAiGenerating] = useState<boolean>(false);

  // Timer
  const [timeLeft, setTimeLeft] = useState<number>(600); // 10 minutes default
  const [timerActive, setTimerActive] = useState<boolean>(false);

  // Exam Result
  const [lastAttempt, setLastAttempt] = useState<ExamAttempt | null>(null);
  const [remediationQuestions, setRemediationQuestions] = useState<any[]>([]);
  const [isRemediating, setIsRemediating] = useState<boolean>(false);
  const [examHistory, setExamHistory] = useState<ExamAttempt[]>(storageService.getExams());
  const [generationError, setGenerationError] = useState('');
  const [generatedExamId, setGeneratedExamId] = useState('');
  const [recoveredExamReady, setRecoveredExamReady] = useState(false);

  const [documents, setDocuments] = useState<DocumentItem[]>(storageService.getDocuments());
  const currentQuestion = activeQuestions[currentIndex];
  const studyJobs = useStudyJobs('exam', (job: PersistentStudyJob) => {
    const questions = job.result_data?.questions;
    if (!Array.isArray(questions) || !questions.length) return;
    setActiveQuestions(questions);
    setGeneratedExamId(job.id);
    setCurrentIndex(0);
    setSelectedAnswers({});
    setIsSubmitted(false);
    setTimerActive(false);
    setRecoveredExamReady(true);
  });
  const drillJobs = useStudyJobs('mistake_drill', (job: PersistentStudyJob) => {
    const questions = job.result_data?.remediationQuestions;
    if (Array.isArray(questions)) setRemediationQuestions(questions);
  });

  // Countdown timer effect
  useEffect(() => {
    let interval: any = null;
    if (timerActive && timeLeft > 0 && !isSubmitted) {
      interval = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            finishExam();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [timerActive, timeLeft, isSubmitted]);

  const handleGenerateAndStart = async () => {
    setGenerationError('');
    if (!selectedDocId && !topic.trim()) {
      setGenerationError('Add a document or enter a topic to create an exam.');
      return;
    }
    setIsAiGenerating(true);
    try {
      let sourceText = '';
      const sourceDoc = documents.find((d) => d.id === selectedDocId);
      if (selectedDocId) {
        if (sourceDoc) sourceText = documentService.citationContextFor(sourceDoc.id);
      }

      const examTopic = topic.trim() || sourceDoc?.name.replace(/\.[^.]+$/, '') || 'Uploaded material';
      const generated = await apiService.generateMcqs({
        subject: selectedSubject,
        topic: examTopic,
        difficulty,
        count: questionCount,
        sourceText: sourceText || undefined,
        sourceDocumentId: sourceDoc?.id,
        academicContext: getStudyAiContext(examTopic)
      });

      if (!generated.length) throw new Error('The AI provider returned no questions');
      setActiveQuestions(generated);
      setGeneratedExamId(`exam_${Date.now()}`);

      setCurrentIndex(0);
      setSelectedAnswers({});
      setIsSubmitted(false);
      setIsStarted(true);
    setRecoveredExamReady(false);
      setTimeLeft(questionCount * 75); // 75 seconds per question
      setTimerActive(true);
      setRemediationQuestions([]);
    } catch (e) {
      console.error(e);
      setGenerationError(e instanceof Error ? e.message : 'Exam generation failed. Please try again.');
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleSelectOption = (optIdx: number) => {
    if (isSubmitted) return;
    setSelectedAnswers((prev) => ({
      ...prev,
      [currentIndex]: optIdx
    }));
  };

  const finishExam = () => {
    setTimerActive(false);
    setIsSubmitted(true);

    let correctCount = 0;
    const mistakes: any[] = [];
    const weakMap: Record<string, number> = {};
    const strongMap: Record<string, number> = {};

    activeQuestions.forEach((q, idx) => {
      const isCorrect = selectedAnswers[idx] === q.correctOptionIndex;
      const t = q.topic || selectedSubject;
      learningIntelligence.recordEvent({
        studentId: storageService.getProfile().id,
        eventType: 'question_attempted', module: 'exam', topicId: t, relatedResourceId: q.id,
        metadata: { difficulty: q.difficulty, answered: selectedAnswers[idx] !== undefined }
      });
      if (selectedAnswers[idx] !== undefined) learningIntelligence.recordEvent({
        studentId: storageService.getProfile().id,
        eventType: isCorrect ? 'question_correct' : 'question_incorrect',
        module: 'exam', topicId: t, relatedResourceId: q.id,
        metadata: { difficulty: q.difficulty, topicLabel: t, verifiedResult: true }
      });
      if (isCorrect) {
        correctCount++;
        strongMap[t] = (strongMap[t] || 0) + 1;
      } else if (selectedAnswers[idx] !== undefined) {
        weakMap[t] = (weakMap[t] || 0) + 1;
        mistakes.push({
          question: q.question,
          userAnswer: q.options[selectedAnswers[idx]] || 'Unanswered',
          correctAnswer: q.options[q.correctOptionIndex],
          explanation: q.explanation,
          topic: t
        });
      }
    });

    const percentage = Math.round((correctCount / activeQuestions.length) * 100);

    const attempt: ExamAttempt = {
      id: `exam_${Date.now()}`,
      examTitle: `${topic || selectedSubject} Examination`,
      subject: selectedSubject,
      topic,
      totalQuestions: activeQuestions.length,
      score: correctCount,
      percentage,
      timeSpentSeconds: (questionCount * 75) - timeLeft,
      weakTopics: Object.keys(weakMap),
      strongTopics: Object.keys(strongMap),
      questions: activeQuestions.map((q, idx) => ({
        question: q.question,
        options: q.options,
        userAnswerIndex: selectedAnswers[idx] ?? -1,
        correctOptionIndex: q.correctOptionIndex,
        isCorrect: selectedAnswers[idx] === q.correctOptionIndex,
        explanation: q.explanation,
        sourceReferences: q.sourceReferences,
        topic: q.topic || selectedSubject
      })),
      completedAt: new Date().toISOString()
    };

    setLastAttempt(attempt);
    storageService.addExam(attempt);
    setExamHistory(storageService.getExams());

    if (percentage >= 70) {
      try {
        confetti({ particleCount: 75, spread: 70, origin: { y: 0.6 } });
      } catch {}
    }
  };

  const handleRemediate = async () => {
    if (!lastAttempt || lastAttempt.weakTopics.length === 0) return;
    setIsRemediating(true);
    try {
      const questions = await apiService.remediateMistakes({
        weakTopics: lastAttempt.weakTopics,
        mistakes: lastAttempt.questions.filter((q) => !q.isCorrect),
        subject: selectedSubject
      });
      setRemediationQuestions(questions);
    } catch (e) {
      console.error(e);
    } finally {
      setIsRemediating(false);
    }
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      
      {/* Top Banner & Exam Configuration */}
      <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
                AI Examination & Diagnostic Arena
              </span>
              <span className="text-xs text-slate-400">· Automated Grading & Mistake Remediation</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white">
              AI MCQ & Examination Arena
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl">
              Simulate full university exam conditions with countdown timers, in-depth grading, and diagnostic analysis of weak topics.
            </p>
          </div>

          {lastAttempt && (
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center gap-4 text-xs font-mono">
              <div>
                <div className="text-[10px] text-slate-400">Last Score</div>
                <div className={`text-lg font-bold ${lastAttempt.percentage >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {lastAttempt.percentage}% ({lastAttempt.score}/{lastAttempt.totalQuestions})
                </div>
              </div>
            </div>
          )}
        </div>

        {generationError && <p role="alert" className="text-sm text-rose-300">{generationError}</p>}
        <StudyJobActivity jobs={studyJobs.jobs} error={studyJobs.error} retry={studyJobs.retry} cancel={studyJobs.cancel} />
        <StudyJobActivity jobs={drillJobs.jobs} error={drillJobs.error} retry={drillJobs.retry} cancel={drillJobs.cancel} />
        {recoveredExamReady && !isStarted && <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-4 text-sm text-cyan-100">
          <p>A generated exam was restored from your Study AI history. Its previous answers and timer were not stored; start a new attempt when you are ready.</p>
          <button onClick={() => { setCurrentIndex(0); setSelectedAnswers({}); setIsSubmitted(false); setTimeLeft(activeQuestions.length * 75); setTimerActive(true); setIsStarted(true); setRecoveredExamReady(false); }} className="mt-3 rounded-lg bg-cyan-500 px-4 py-2 font-bold text-slate-950">Start restored exam</button>
        </div>}
        {/* Configuration Controls */}
        {!isStarted && (
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Optional exam topic (or use the full uploaded document)..."
                className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-400 outline-none flex-1 min-w-[180px]"
              />

              <DocumentSourcePicker documents={documents} selectedDocId={selectedDocId} onSelect={setSelectedDocId} onDocumentsChange={setDocuments} />

              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 outline-none"
              >
                <option value={5}>5 Questions (Express)</option>
                <option value={10}>10 Questions (Standard)</option>
                <option value={15}>15 Questions (Midterm)</option>
                <option value={20}>20 Questions (Comprehensive)</option>
              </select>

              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as any)}
                className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 outline-none"
              >
                <option value="easy">Easy (Fundamentals)</option>
                <option value="medium">Medium (Standard)</option>
                <option value="hard">Hard (DIU Midterm/Final)</option>
              </select>
            </div>

            <button
              onClick={handleGenerateAndStart}
              disabled={isAiGenerating}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold inline-flex items-center gap-2 shadow-md transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {isAiGenerating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>Generate & Launch Exam</span>
            </button>
          </div>
        )}
      </div>

      {/* Active Exam Interface */}
      {isStarted && activeQuestions.length > 0 && (
        <div className="space-y-5">
          {isSubmitted && <MaterialSavePanel key={generatedExamId} idempotencyKey={generatedExamId} title={`${topic.trim() || 'Practice'} Exam`} subject={selectedSubject} category="Exams" description={`Generated a ${activeQuestions.length}-question ${difficulty} practice exam for ${topic || 'the selected source'}.`} fileName={studyMaterialFilename(topic.trim() || 'Practice_Exam', 'Exam')} mimeType="text/plain; charset=utf-8" content={formatExamExport({ title: topic.trim() || 'Practice Exam', subject: selectedSubject, difficulty, questions: activeQuestions })} />}
          
          {/* Top Progress & Timer Bar */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono font-bold text-cyan-300">
                Question {currentIndex + 1} of {activeQuestions.length}
              </span>
              <span className="text-xs text-slate-400 font-mono">
                ({Object.keys(selectedAnswers).length} answered)
              </span>
            </div>

            {/* Countdown Timer */}
            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold ${
              timeLeft < 60 ? 'bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse' : 'bg-slate-950 border-slate-800 text-cyan-300'
            }`}>
              <Clock className="w-3.5 h-3.5" />
              <span>Time Remaining: {formatTimer(timeLeft)}</span>
            </div>

            <button
              onClick={finishExam}
              disabled={isSubmitted}
              className="px-4 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              Submit Exam
            </button>
          </div>

          {/* Active Question Box */}
          <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-6 shadow-xl">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                <span className="text-cyan-400 font-bold">{currentQuestion?.subject}</span>
                <span className="capitalize">{currentQuestion?.difficulty}</span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-white leading-relaxed">
                {currentQuestion?.question}
              </h3>
            </div>

            {/* Options List */}
            <div className="space-y-3">
              {currentQuestion?.options.map((opt, idx) => {
                const isSelected = selectedAnswers[currentIndex] === idx;
                const isCorrect = isSubmitted && idx === currentQuestion.correctOptionIndex;
                const isUserWrong = isSubmitted && isSelected && idx !== currentQuestion.correctOptionIndex;

                let optClass = 'bg-slate-950/60 border-slate-800 text-slate-200 hover:bg-slate-950 hover:border-slate-700';
                if (isSelected && !isSubmitted) {
                  optClass = 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300 font-bold';
                }
                if (isCorrect) {
                  optClass = 'bg-emerald-500/20 border-emerald-500 text-emerald-300 font-bold';
                }
                if (isUserWrong) {
                  optClass = 'bg-rose-500/20 border-rose-500 text-rose-300 font-bold';
                }

                return (
                  <div
                    key={idx}
                    onClick={() => handleSelectOption(idx)}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${optClass}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-xs font-mono font-bold shrink-0">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="text-xs sm:text-sm">{opt}</span>
                    </div>

                    {isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                    {isUserWrong && <XCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                  </div>
                );
              })}
            </div>

            {/* Explanation (Shown when submitted) */}
            {isSubmitted && (
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1.5 animate-in fade-in duration-200">
                <div className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Academic Explanation:</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {currentQuestion?.explanation}
                </p>
                {currentQuestion?.sourceReferences?.length ? <div className="flex flex-wrap gap-1.5 border-t border-slate-800 pt-2">
                  <span className="w-full text-[10px] font-semibold uppercase tracking-wide text-cyan-300">Source references</span>
                  {currentQuestion.sourceReferences.map((reference) => <span key={reference} className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200">{reference}</span>)}
                </div> : null}
              </div>
            )}

            {/* Pagination Controls */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
              <button
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                className="px-4 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>

              <div className="flex items-center gap-1 max-w-[200px] overflow-x-auto">
                {activeQuestions.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setCurrentIndex(i)}
                    className={`w-7 h-7 rounded-lg text-xs font-mono font-semibold ${
                      i === currentIndex
                        ? 'bg-cyan-500 text-slate-950'
                        : selectedAnswers[i] !== undefined
                        ? 'bg-slate-800 text-cyan-300'
                        : 'bg-slate-950 text-slate-500'
                    }`}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>

              {currentIndex < activeQuestions.length - 1 ? (
                <button
                  onClick={() => setCurrentIndex((prev) => Math.min(activeQuestions.length - 1, prev + 1))}
                  className="px-4 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 cursor-pointer"
                >
                  Next
                </button>
              ) : (
                <button
                  onClick={finishExam}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  {isSubmitted ? 'View Report' : 'Complete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Post-Exam Diagnostic & Weak Topics Remediation Report */}
      {isSubmitted && lastAttempt && (
        <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-6 shadow-xl animate-in fade-in duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <Award className="w-5 h-5 text-cyan-400" />
                <span>Diagnostic Performance Analysis</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Targeting misconceptions and solidifying syllabus competency
              </p>
            </div>

            <button
              onClick={() => {
                setIsStarted(false);
                setIsSubmitted(false);
              }}
              className="px-4 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Start Another Exam
            </button>
          </div>

          {/* Breakdown Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-center space-y-1">
              <div className="text-slate-400">Total Score</div>
              <div className="text-3xl font-black text-cyan-400 font-mono">
                {lastAttempt.percentage}%
              </div>
              <div className="text-[11px] text-slate-400">
                {lastAttempt.score} of {lastAttempt.totalQuestions} correct
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
              <div className="text-slate-400 font-semibold flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>Strong Topics</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {lastAttempt.strongTopics.map((t, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 font-mono text-[10px]">
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
              <div className="text-slate-400 font-semibold flex items-center gap-1.5 text-rose-400">
                <AlertTriangle className="w-4 h-4" />
                <span>Weak Topics</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {lastAttempt.weakTopics.map((t, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-300 font-mono text-[10px]">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Targeted Remediation Trigger Button */}
          {lastAttempt.weakTopics.length > 0 && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-cyan-950/40 via-slate-950 to-slate-950 border border-cyan-500/30 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Target className="w-4 h-4 text-cyan-400" />
                  <span>Targeted Remediation for Mistakes</span>
                </h4>
                <p className="text-xs text-slate-400">
                  Generate adaptive practice questions specifically addressing your errors on {lastAttempt.weakTopics.join(', ')}.
                </p>
              </div>

              <button
                onClick={handleRemediate}
                disabled={isRemediating}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 shrink-0 cursor-pointer shadow-md"
              >
                {isRemediating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>Generate Targeted Practice</span>
              </button>
            </div>
          )}

          {/* Remediation Practice Cards */}
          {remediationQuestions.length > 0 && (
            <div className="space-y-4 pt-2">
              <h4 className="text-sm font-bold text-cyan-400">
                Remediation Drill Questions:
              </h4>
              {remediationQuestions.map((rq, idx) => (
                <div key={idx} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                  <div className="font-bold text-white">
                    {idx + 1}. {rq.question}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {rq.options.map((opt: string, oi: number) => (
                      <div
                        key={oi}
                        className={`p-2 rounded-xl border ${
                          oi === rq.correctOptionIndex
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 font-bold'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        {String.fromCharCode(65 + oi)}. {opt}
                      </div>
                    ))}
                  </div>
                  <div className="text-[11px] text-cyan-300/90 pt-1">
                    💡 <strong>Insight:</strong> {rq.explanation}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Historical Exams Drawer */}
      {remediationQuestions.length > 0 && <MaterialSavePanel key={`${generatedExamId}_remediation`} idempotencyKey={`${generatedExamId}_remediation`} title={`${topic.trim() || 'Exam'} Mistake Drill`} subject={selectedSubject} category="Exams" description={`AI generated ${remediationQuestions.length} follow-up questions based on mistakes in the ${topic || 'practice exam'}.`} fileName={studyMaterialFilename(topic.trim() || 'Mistake_Drill', 'Mistake_Drill')} mimeType="text/plain; charset=utf-8" content={formatExamExport({ title: `${topic.trim() || 'Exam'} Mistake Drill`, subject: selectedSubject, difficulty, questions: remediationQuestions })} />}
      {examHistory.length > 0 && !isStarted && (
        <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <History className="w-4 h-4 text-cyan-400" />
            <span>Recent Exam Attempts ({examHistory.length})</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {examHistory.slice(0, 4).map((eh) => (
              <div
                key={eh.id}
                className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-bold text-white truncate max-w-[200px]">{eh.examTitle}</div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {new Date(eh.completedAt).toLocaleDateString()} · {eh.score}/{eh.totalQuestions} Questions
                  </div>
                </div>
                <div className={`text-base font-black font-mono ${eh.percentage >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {eh.percentage}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
};
