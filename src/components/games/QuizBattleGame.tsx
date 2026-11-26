import React, { useState, useEffect, useRef } from 'react';
import { DocumentItem, ExamAttempt, MCQQuestion, QBankTaxonomy } from '../../types';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { qbankService } from '../../services/qbank';
import { documentService } from '../../services/documents';
import { learningIntelligence } from '../../services/learningIntelligence';
import { Swords, Clock, Award, RotateCcw, ArrowRight, Copy, Check, UploadCloud, Loader2 } from 'lucide-react';
import confetti from 'canvas-confetti';

export const QuizBattleGame: React.FC = () => {
  const profile = storageService.getProfile();
  const academicPlan = storageService.getAcademicProfile(profile.id);
  const plannedCourse = academicPlan
    ? academicPlan.courses.find((course) => course.curriculumSemester === academicPlan.curriculumSemester) || academicPlan.courses[0]
    : undefined;
  const [mode, setMode] = useState<'solo' | 'pvp'>('solo');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [taxonomy, setTaxonomy] = useState<QBankTaxonomy | null>(null);
  const [taxonomyError, setTaxonomyError] = useState('');
  const [departmentId, setDepartmentId] = useState(academicPlan?.departmentId ? String(academicPlan.departmentId) : '');
  const [semesterId, setSemesterId] = useState('');
  const [courseId, setCourseId] = useState(plannedCourse ? String(plannedCourse.courseId) : '');
  const [documents, setDocuments] = useState<DocumentItem[]>(storageService.getDocuments());
  const [selectedDocId, setSelectedDocId] = useState('');
  const [questionCount, setQuestionCount] = useState<30 | 60 | 80>(30);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const uploadRef = useRef<HTMLInputElement>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [inputCode, setInputCode] = useState<string>('');
  const [isMatchActive, setIsMatchActive] = useState<boolean>(false);
  const [currentQuestions, setCurrentQuestions] = useState<MCQQuestion[]>([]);
  const [qIndex, setQIndex] = useState<number>(0);
  const [timerSeconds, setTimerSeconds] = useState<number>(15);
  const [playerScore, setPlayerScore] = useState<number>(0);
  const [opponentScore, setOpponentScore] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isAnswerRevealed, setIsAnswerRevealed] = useState<boolean>(false);
  const [isMatchOver, setIsMatchOver] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [isHost, setIsHost] = useState<boolean>(true);

  const pollTimerRef = useRef<any>(null);
  const matchStartedAtRef = useRef(0);

  useEffect(() => {
    let active = true;
    qbankService.getTaxonomy().then((data) => { if (active) setTaxonomy(data); })
      .catch((error) => { if (active) setTaxonomyError(error instanceof Error ? error.message : 'Could not load the DIU course catalogue.'); });
    return () => { active = false; };
  }, []);

  const availableCourses = taxonomy?.courses.filter((course) => !departmentId || course.departmentId === Number(departmentId)) || [];

  const uploadDocument = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    setGenerationError('');
    setIsGenerating(true);
    try {
      const uploaded: DocumentItem[] = [];
      for (const file of files) {
        setGenerationProgress(`Reading ${file.name}…`);
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
          reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(`Could not read ${file.name}.`));
          reader.readAsDataURL(file);
        });
        const parsed = await apiService.parseDocument({ fileName: file.name, fileType: file.type || 'application/octet-stream', fileBase64: dataUrl, studentId: profile.id });
        if (!parsed.extractedText?.trim()) throw new Error(`No readable text was extracted from ${file.name}. Try a clearer scan or a text-based copy.`);
        uploaded.push(parsed);
      }
      const next = [...uploaded, ...documents.filter((doc) => !uploaded.some((item) => item.id === doc.id))];
      setDocuments(next);
      storageService.saveDocuments(next);
      setSelectedDocId(uploaded[0].id);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'Could not analyze the selected files.');
    } finally {
      setIsGenerating(false);
      setGenerationProgress('');
    }
  };

  const startMatch = async () => {
    setGenerationError('');
    let subject = '';
    let sourceText = '';
    const selectedDocument = documents.find((doc) => doc.id === selectedDocId);
    if (selectedDocument) {
      subject = selectedDocument.name.replace(/\.[^.]+$/, '');
      sourceText = documentService.citationContextFor(selectedDocument.id);
    } else if (departmentId && semesterId && courseId) {
      const department = taxonomy?.departments.find((item) => item.id === Number(departmentId));
      const semester = taxonomy?.semesters.find((item) => item.id === Number(semesterId));
      subject = taxonomy?.courses.find((item) => item.id === Number(courseId))?.name || '';
      try {
        setIsGenerating(true);
        setGenerationProgress('Finding published papers for this course and semester…');
        const papers = await qbankService.getQuestions({ departmentId: Number(departmentId), semesterId: Number(semesterId), courseId: Number(courseId), pageSize: 30 });
        const details = await Promise.all(papers.items.slice(0, 15).map((paper) => qbankService.getQuestion(paper.id).catch(() => null)));
        sourceText = details.flatMap((paper) => paper?.submissions?.filter((submission) => submission.status === 'published').map((submission) => submission.text?.trim() || '') || []).filter(Boolean).join('\n\n');
        if (!sourceText.trim()) throw new Error(`No readable question text is available for ${subject}, ${semester?.name || 'the selected semester'} (${department?.shortName || 'department'}). Upload lecture material to generate a grounded battle.`);
      } catch (error) {
        setGenerationError(error instanceof Error ? error.message : 'Could not load readable question bank material.');
        setIsGenerating(false);
        setGenerationProgress('');
        return;
      }
    } else {
      setGenerationError('Upload a document or choose a department, semester, and course first.');
      return;
    }
    if (!sourceText.trim()) {
      setGenerationError('This source has no readable extracted text. Choose another file or retry with a clearer scan.');
      setIsGenerating(false);
      return;
    }
    if (sourceText.trim().length < questionCount * 40) {
      setGenerationError(`This source has ${sourceText.trim().length.toLocaleString()} readable characters, which is too little for ${questionCount} distinct questions. Try a larger document or a smaller battle.`);
      setIsGenerating(false);
      setGenerationProgress('');
      return;
    }
    setSelectedCategory(subject);

    let questions: MCQQuestion[] = [];
    const batchCount = Math.ceil(questionCount / 10);
    const boundaries = Array.from({ length: batchCount + 1 }, (_, index) => {
      const nominal = Math.floor(index * sourceText.length / batchCount);
      if (index === 0 || index === batchCount) return nominal;
      const nextLine = sourceText.indexOf('\n', nominal);
      if (nextLine >= nominal && nextLine - nominal <= 800) return nextLine + 1;
      const previousLine = sourceText.lastIndexOf('\n', nominal);
      return previousLine >= 0 && nominal - previousLine <= 800 ? previousLine + 1 : nominal;
    });
    const sourceParts = Array.from({ length: batchCount }, (_, index) => sourceText.slice(boundaries[index], boundaries[index + 1]).trim());
    try {
      setIsGenerating(true);
      for (let index = 0; index < batchCount; index += 1) {
        const count = Math.min(10, questionCount - questions.length);
        setGenerationProgress(`Generating question set ${index + 1} of ${batchCount}…`);
        const generated = await apiService.generateMcqs({ subject: subject || 'Uploaded study material', topic: `Key concepts from section ${index + 1} of ${batchCount}`, difficulty, count, sourceText: sourceParts[index] });
        const valid = generated.filter((item: any) => typeof item.question === 'string' && Array.isArray(item.options) && item.options.length === 4 && Number.isInteger(item.correctOptionIndex) && item.correctOptionIndex >= 0 && item.correctOptionIndex < 4)
          .map((item: any, itemIndex: number) => ({ ...item, id: item.id || `battle_${index}_${itemIndex}`, subject: item.subject || subject, difficulty: item.difficulty || difficulty } as MCQQuestion));
        questions = [...questions, ...valid];
      }
      const seen = new Set<string>();
      questions = questions.filter((item) => {
        const key = item.question.trim().toLowerCase().replace(/\s+/g, ' ');
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, questionCount);
      if (questions.length !== questionCount) throw new Error(`The AI produced ${questions.length} distinct valid questions, but ${questionCount} were requested. Try a larger or clearer source, or choose a smaller battle.`);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'Question generation failed. No sample questions were substituted.');
      setIsGenerating(false);
      setGenerationProgress('');
      return;
    }
    let createdRoomCode = '';
    if (mode === 'pvp') {
      try {
        setGenerationProgress('Creating a shared battle room…');
        const roomResult = await apiService.createQuizRoom(profile.id, profile.displayName, subject, questions);
        if (!roomResult?.room?.code) throw new Error(roomResult?.error || 'Could not create the shared battle room.');
        createdRoomCode = roomResult.room.code;
      } catch (error) {
        setGenerationError(error instanceof Error ? error.message : 'Could not create a battle room.');
        setIsGenerating(false);
        setGenerationProgress('');
        return;
      }
    }
    setIsGenerating(false);
    setGenerationProgress('');
    setCurrentQuestions(questions);
    setAnswers({});
    setQIndex(0);
    setPlayerScore(0);
    setOpponentScore(0);
    setSelectedOption(null);
    setIsAnswerRevealed(false);
    setIsMatchOver(false);
    setIsMatchActive(true);
    setTimerSeconds(15);
    matchStartedAtRef.current = Date.now();
    if (createdRoomCode) { setRoomCode(createdRoomCode); setIsHost(true); }
  };

  const handleJoinPvpRoom = async () => {
    const code = inputCode.trim().toUpperCase();
    if (!code) return;
    try {
      const res = await apiService.joinQuizRoom(code, profile.id, profile.displayName);
      if (res?.room?.questions?.length) {
        const sharedQuestions = res.room.questions as MCQQuestion[];
        setRoomCode(res.room.code);
        setIsHost(false);
        setMode('pvp');
        setCurrentQuestions(sharedQuestions);
        setAnswers({});
        setQIndex(0);
        setPlayerScore(0);
        setOpponentScore(0);
        setSelectedOption(null);
        setIsAnswerRevealed(false);
        setIsMatchOver(false);
        setIsMatchActive(true);
        setTimerSeconds(15);
        matchStartedAtRef.current = Date.now();
      } else if (res?.error) {
        setGenerationError(res.error || 'This room has no generated question set.');
      }
    } catch (e) {
      setGenerationError(e instanceof Error ? e.message : 'Could not join the battle room.');
    }
  };

  // Sync multiplayer scores in PVP mode
  useEffect(() => {
    if (mode !== 'pvp' || !isMatchActive || isMatchOver) {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      return;
    }

    const syncQuiz = async () => {
      try {
        const res = await apiService.getQuizRoom(roomCode);
        if (res && res.room) {
          const r = res.room;
          if (isHost) {
            setOpponentScore(r.guestScore || 0);
          } else {
            setOpponentScore(r.hostScore || 0);
          }
        }
      } catch (e) {}
    };

    pollTimerRef.current = setInterval(syncQuiz, 1200);
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [mode, isMatchActive, isMatchOver, roomCode, isHost]);

  // Round Timer loop
  useEffect(() => {
    if (!isMatchActive || isAnswerRevealed || isMatchOver) return;

    if (timerSeconds <= 0) {
      handleTimeExpired();
      return;
    }

    const interval = setInterval(() => {
      setTimerSeconds((prev) => prev - 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [isMatchActive, isAnswerRevealed, isMatchOver, timerSeconds]);

  const handleTimeExpired = () => {
    setIsAnswerRevealed(true);
    setAnswers((current) => ({ ...current, [qIndex]: -1 }));
    const question = currentQuestions[qIndex];
    if (question) learningIntelligence.recordEvent({ studentId: profile.id, eventType: 'question_attempted', module: 'quiz_battle', relatedResourceId: question.id, metadata: { timedOut: true, subject: question.subject } });
  };

  const handleSelectAnswer = async (optionIdx: number) => {
    if (isAnswerRevealed) return;
    setSelectedOption(optionIdx);
    setIsAnswerRevealed(true);
    setAnswers((current) => ({ ...current, [qIndex]: optionIdx }));

    const q = currentQuestions[qIndex];
    const isCorrect = optionIdx === q.correctOptionIndex;
    learningIntelligence.recordEvent({ studentId: profile.id, eventType: 'question_answered', module: 'quiz_battle', topicId: q.topic || q.subject, relatedResourceId: q.id, metadata: { correct: isCorrect, subject: q.subject, difficulty: q.difficulty }, idempotencyKey: `quiz-answer:${profile.id}:${q.id}` });

    let pointsEarned = 0;
    if (isCorrect) {
      pointsEarned = 100 + timerSeconds * 5;
      setPlayerScore((prev) => prev + pointsEarned);
    }

    if (mode === 'pvp') {
      // Sync score to server
      apiService.submitQuizScore(roomCode, profile.id, pointsEarned, qIndex);
    }
  };

  const handleNextQuestion = () => {
    if (qIndex < currentQuestions.length - 1) {
      setQIndex((prev) => prev + 1);
      setSelectedOption(null);
      setIsAnswerRevealed(false);
      setTimerSeconds(15);
    } else {
      endMatch();
    }
  };

  const endMatch = () => {
    setIsMatchOver(true);
    if (mode === 'pvp' ? playerScore >= opponentScore : playerScore > 0) {
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
    }
    const correctCount = currentQuestions.reduce((total, question, index) => total + (answers[index] === question.correctOptionIndex ? 1 : 0), 0);
    const attempt: ExamAttempt = {
      id: `battle_${profile.id}_${Date.now()}`,
      examTitle: `${selectedCategory || 'Study Material'} Quiz Battle`,
      subject: selectedCategory || 'Study Material',
      totalQuestions: currentQuestions.length,
      score: correctCount,
      percentage: currentQuestions.length ? Math.round(correctCount / currentQuestions.length * 100) : 0,
      timeSpentSeconds: matchStartedAtRef.current ? Math.max(0, Math.floor((Date.now() - matchStartedAtRef.current) / 1000)) : 0,
      weakTopics: [], strongTopics: [],
      questions: currentQuestions.map((question, index) => ({ question: question.question, options: question.options, userAnswerIndex: answers[index] ?? -1, correctOptionIndex: question.correctOptionIndex, isCorrect: answers[index] === question.correctOptionIndex, explanation: question.explanation, topic: question.topic })),
      completedAt: new Date().toISOString()
    };
    storageService.addExam(attempt);
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const currentQ = currentQuestions[qIndex];

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      
      {!isMatchActive ? (
        <div className="max-w-lg mx-auto py-8 text-center space-y-6">
          <div className="p-3 bg-indigo-500/10 text-indigo-400 rounded-2xl w-14 h-14 mx-auto flex items-center justify-center">
            <Swords className="w-8 h-8" />
          </div>

          <div>
            <h3 className="text-xl font-bold text-white">Quiz Battle Arena</h3>
            <p className="text-xs text-slate-400 mt-1">
              Synchronous academic showdown with department-based challenges and live multiplayer scoreboards
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
            <div className="sm:col-span-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-3">
              <div className="text-xs font-semibold text-slate-200">Choose a source</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="text-[11px] text-slate-400">Department
                  <select value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setCourseId(''); setSelectedDocId(''); }} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-white">
                    <option value="">Choose department</option>{taxonomy?.departments.map((item) => <option key={item.id} value={item.id}>{item.shortName} — {item.name}</option>)}
                  </select>
                </label>
                <label className="text-[11px] text-slate-400">Semester
                  <select value={semesterId} onChange={(event) => { setSemesterId(event.target.value); setSelectedDocId(''); }} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-white">
                    <option value="">Choose semester</option>{taxonomy?.semesters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className="text-[11px] text-slate-400">Course
                  <select value={courseId} onChange={(event) => { setCourseId(event.target.value); setSelectedDocId(''); }} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-white">
                    <option value="">Choose course</option>{availableCourses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              </div>
              {taxonomyError && <p role="alert" className="text-[11px] text-amber-300">Course catalogue unavailable: {taxonomyError}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <select value={selectedDocId} onChange={(event) => { setSelectedDocId(event.target.value); if (event.target.value) { setDepartmentId(''); setSemesterId(''); setCourseId(''); } }} className="max-w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-cyan-200">
                  <option value="">Use selected DIU course or choose uploaded file</option>{documents.filter((doc) => doc.studentId === profile.id || profile.id === 'guest' && (!doc.studentId || doc.studentId === 'guest')).map((doc) => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
                </select>
                <input ref={uploadRef} type="file" multiple accept=".pdf,.ppt,.pptx,.doc,.docx,.txt,.md,.jpg,.jpeg,.png,.webp" onChange={uploadDocument} className="hidden" />
                <button type="button" disabled={isGenerating} onClick={() => uploadRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 px-3 py-2 text-xs text-cyan-200 disabled:opacity-50"><UploadCloud className="h-4 w-4" />Add PDF, PPT, DOCX, text or image</button>
              </div>
            </div>
            <label className="text-xs text-slate-400">Questions per battle
              <select value={questionCount} onChange={(event) => setQuestionCount(Number(event.target.value) as 30 | 60 | 80)} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
                <option value={30}>30 questions</option><option value={60}>60 questions</option><option value={80}>80 questions</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Difficulty
              <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as 'easy' | 'medium' | 'hard')} className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
                <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
              </select>
            </label>
          </div>
          {generationError && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-left text-xs text-rose-200">{generationError}</p>}
          {generationProgress && <p role="status" className="inline-flex items-center gap-2 text-xs text-cyan-200"><Loader2 className="h-3.5 w-3.5 animate-spin" />{generationProgress}</p>}

          <div className="grid grid-cols-2 gap-3 text-left">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Battle Mode</label>
              <div className="flex gap-2">
                <button
                  onClick={() => setMode('solo')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    mode === 'solo' ? 'bg-indigo-600 text-white font-bold' : 'bg-slate-950 border border-slate-800 text-slate-400'
                  }`}
                >
                  Solo Challenge
                </button>
                <button
                  onClick={() => setMode('pvp')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    mode === 'pvp' ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-950 border border-slate-800 text-slate-400'
                  }`}
                >
                  Room 1v1
                </button>
              </div>
            </div>
          </div>

          {mode === 'pvp' && (
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3 text-left">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400 font-medium">Join Existing Room:</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Enter room code"
                    value={inputCode}
                    onChange={(e) => setInputCode(e.target.value)}
                    className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1 text-xs text-white font-mono w-28 uppercase"
                  />
                  <button
                    onClick={handleJoinPvpRoom}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded cursor-pointer"
                  >
                    Join
                  </button>
                </div>
              </div>
            </div>
          )}

          <button
            onClick={startMatch}
            disabled={isGenerating}
            className="w-full py-3 bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-slate-950 font-bold rounded-xl text-sm transition-transform active:scale-95 cursor-pointer shadow-lg shadow-cyan-500/20"
          >
            {isGenerating ? 'Analyzing & generating…' : mode === 'pvp' ? 'Host & Launch Room' : 'Generate & Launch Battle'}
          </button>
        </div>
      ) : !isMatchOver ? (
        <div>
          {/* Live Scoreboard Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-xs text-white">
                {profile.displayName}
              </span>
              <span className="font-mono text-cyan-400 font-extrabold text-sm tabular-nums">
                {playerScore} pts
              </span>
            </div>

            {/* Countdown Badge */}
            <div className="flex items-center gap-1.5 px-3 py-1 bg-slate-950 border border-slate-800 rounded-full font-mono text-xs text-white">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span className={`font-bold tabular-nums ${timerSeconds <= 5 ? 'text-rose-400 animate-pulse' : 'text-white'}`}>
                {timerSeconds}s
              </span>
            </div>

            {mode === 'pvp' && <div className="flex items-center gap-3">
              <span className="font-mono text-indigo-400 font-extrabold text-sm tabular-nums">
                {opponentScore} pts
              </span>
              <span className="font-semibold text-xs text-slate-400">
                Room Peer ({roomCode})
              </span>
            </div>}
          </div>

          {mode === 'pvp' && (
            <div className="my-2 flex items-center justify-between text-[11px] font-mono text-slate-400 bg-slate-950/60 px-3 py-1 rounded border border-slate-800">
              <span>Room: {roomCode}</span>
              <button onClick={copyRoomCode} className="text-cyan-400 hover:underline cursor-pointer flex items-center gap-1">
                {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCode ? 'Copied' : 'Share Code'}</span>
              </button>
            </div>
          )}

          {/* Question Text */}
          <div className="my-6">
            <div className="text-[11px] font-mono uppercase text-cyan-400 mb-1">
              Round {qIndex + 1} of {currentQuestions.length} · {currentQ.subject}
            </div>
            <h4 className="text-base md:text-lg font-semibold text-slate-100 leading-relaxed whitespace-pre-wrap">
              {currentQ.question}
            </h4>
          </div>

          {/* Options */}
          <div className="space-y-3">
            {currentQ.options.map((opt, idx) => {
              const isSelected = selectedOption === idx;
              const isCorrectAnswer = isAnswerRevealed && idx === currentQ.correctOptionIndex;
              const isWrongPicked = isAnswerRevealed && isSelected && idx !== currentQ.correctOptionIndex;

              return (
                <button
                  key={idx}
                  onClick={() => handleSelectAnswer(idx)}
                  disabled={isAnswerRevealed}
                  className={`w-full p-4 rounded-xl border text-left text-xs md:text-sm font-medium transition-all flex items-center gap-3 cursor-pointer ${
                    isCorrectAnswer
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200'
                      : isWrongPicked
                      ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                      : isSelected
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:bg-slate-800/40 hover:border-slate-700'
                  }`}
                >
                  <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center text-xs font-mono shrink-0">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>

          {/* Explanation if revealed */}
          {isAnswerRevealed && (
            <div className="mt-4 p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300">
              <strong className="text-cyan-400 block mb-0.5">Rationale:</strong>
              {currentQ.explanation}
              {currentQ.sourceReferences?.length ? <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-700 pt-2">
                <span className="w-full text-[10px] font-semibold uppercase tracking-wide text-cyan-300">Source references</span>
                {currentQ.sourceReferences.map((reference) => <span key={reference} className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200">{reference}</span>)}
              </div> : null}
            </div>
          )}

          {/* Footer Controls */}
          {isAnswerRevealed && (
            <div className="flex justify-end mt-6 pt-4 border-t border-slate-800">
              <button
                onClick={handleNextQuestion}
                className="px-5 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>{qIndex === currentQuestions.length - 1 ? 'Show Winner' : 'Next Round'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Winner Summary */
        <div className="max-w-md mx-auto py-8 text-center space-y-6">
          <Award className={`w-14 h-14 mx-auto ${mode === 'solo' || playerScore >= opponentScore ? 'text-amber-400' : 'text-slate-400'}`} />
          <div>
            <h3 className="text-2xl font-black text-white">
              {mode === 'solo' ? 'Challenge complete' : playerScore > opponentScore ? 'Victory!' : playerScore === opponentScore ? 'Tied Battle!' : 'Defeat'}
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Final Score: <strong className="text-cyan-400 font-mono">{playerScore}</strong> points · {currentQuestions.reduce((count, question, index) => count + (answers[index] === question.correctOptionIndex ? 1 : 0), 0)} / {currentQuestions.length} correct
              {mode === 'pvp' && <> · Peer <strong className="text-indigo-400 font-mono">{opponentScore}</strong></>}
            </p>
          </div>

          <button
            onClick={startMatch}
            className="px-6 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Rematch</span>
          </button>
        </div>
      )}

    </div>
  );
};
