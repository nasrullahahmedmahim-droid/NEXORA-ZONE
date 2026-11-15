import React, { useEffect, useMemo, useState, useRef } from 'react';
import { apiService } from '../../services/api';
import { storageService } from '../../services/storage';
import { documentService } from '../../services/documents';
import { documentFollowUps } from '../../services/documentContext';
import { newTutorSessionId, readTutorSession, readTutorSessions, writeTutorSessions, upsertTutorSession, TutorChatMessage as ChatMessage } from '../../services/aiTutorSession';
import { learningIntelligence } from '../../services/learningIntelligence';
import { MathText } from './MathText';
import { DocumentItem, QBankTaxonomy } from '../../types';
import { qbankService } from '../../services/qbank';
import { MaterialSavePanel } from './MaterialSavePanel';
import {
  Send,
  Bot,
  User,
  Sparkles,
  Code2,
  BookOpen,
  Calculator,
  RefreshCw,
  Image,
  X,
  Copy,
  Check,
  Cpu,
  Settings,
  HelpCircle,
  FileQuestion,
  FileText,
  Layers,
  Plus
} from 'lucide-react';

function controllerAborted(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export const AiTutor: React.FC = () => {
  const [ownerId, setOwnerId] = useState(() => storageService.getProfile()?.id || 'guest');
  const [initialTutorSessions] = useState(() => readTutorSessions(window.localStorage, ownerId));
  const [sessions, setSessions] = useState(initialTutorSessions);
  const [tutorSessionId, setTutorSessionId] = useState(initialTutorSessions[0]?.id || newTutorSessionId());
  const [sessionOwner, setSessionOwner] = useState(ownerId);
  const savedAcademicProfile = storageService.getAcademicProfile(storageService.getProfile().id);
  const [taxonomy, setTaxonomy] = useState<QBankTaxonomy | null>(null);
  const [taxonomyError, setTaxonomyError] = useState('');
  const [departmentId, setDepartmentId] = useState<number | ''>(savedAcademicProfile?.departmentId ?? '');
  const [semester, setSemester] = useState<string>(savedAcademicProfile?.curriculumSemester || '');
  const [courseId, setCourseId] = useState<number | ''>(() => savedAcademicProfile?.courses[0]?.courseId ?? '');
  const [mode, setMode] = useState<'explanation' | 'step-by-step' | 'code-breakdown' | 'exam-oriented'>('step-by-step');
  const [inputQuery, setInputQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Multimodal image attachment
  const [attachedImages, setAttachedImages] = useState<Array<{ base64: string; mimeType: string; name: string }>>([]);
  // Document attachment (PDF/DOCX/PPTX/TXT/MD/images) — extracted once, reused as AI context
  const [attachedDocs, setAttachedDocs] = useState<DocumentItem[]>(() => documentService.list(ownerId).filter((doc) => (initialTutorSessions[0]?.documentIds || []).includes(doc.id)));
  const [docProcessing, setDocProcessing] = useState<string | null>(null);
  const [docPickerOpen, setDocPickerOpen] = useState(false);
  const [libraryDocs, setLibraryDocs] = useState<DocumentItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  // Provider choice and credentials stay server-side; students use automatic routing.
  const provider = 'openrouter' as const;
  const [showConfig, setShowConfig] = useState<boolean>(false);

  const [messages, setMessages] = useState<ChatMessage[]>(initialTutorSessions[0]?.messages || []);
  const requestController = useRef<{ controller: AbortController; conversationId: string; ownerId: string } | null>(null);
  const activeRequestId = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    qbankService.getTaxonomy().then((data) => {
      if (!active) return;
      setTaxonomy(data);
      const academic = storageService.getAcademicProfile(storageService.getProfile().id);
      if (academic?.departmentId) {
        setDepartmentId((current) => current || academic.departmentId || '');
        setSemester((current) => current || academic.curriculumSemester || '');
        setCourseId((current) => current || academic.courses[0]?.courseId || '');
      }
    }).catch((error) => {
      if (active) setTaxonomyError(error instanceof Error ? error.message : 'Could not load the DIU course catalogue.');
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const accountChanged = () => {
      requestController.current?.controller.abort();
      requestController.current = null;
      activeRequestId.current = null;
      setIsLoading(false);
      setOwnerId(storageService.getProfile()?.id || 'guest');
    };
    window.addEventListener('nexora:account-data-restored', accountChanged);
    return () => {
      window.removeEventListener('nexora:account-data-restored', accountChanged);
      requestController.current?.controller.abort();
    };
  }, []);

  useEffect(() => {
    if (sessionOwner === ownerId) return;
    const ownerSessions = readTutorSessions(window.localStorage, ownerId);
    const session = ownerSessions[0] || readTutorSession(window.localStorage, ownerId);
    setMessages(session.messages);
    setAttachedDocs(documentService.list(ownerId).filter((doc) => session.documentIds.includes(doc.id)));
    setTutorSessionId(session.id);
    setSessions(ownerSessions);
    setSessionOwner(ownerId);
  }, [ownerId, sessionOwner]);

  useEffect(() => {
    if (sessionOwner !== ownerId) return;
    const timer = window.setTimeout(() => {
      const title = messages.find((message) => message.role === 'user')?.content.slice(0, 72) || 'New conversation';
      const persisted = readTutorSessions(window.localStorage, ownerId);
      const next = upsertTutorSession(persisted, { id: tutorSessionId, messages, documentIds: attachedDocs.map((doc) => doc.id), title, updatedAt: new Date().toISOString() });
      setSessions(next);
      writeTutorSessions(window.localStorage, ownerId, next);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [attachedDocs, messages, ownerId, sessionOwner, tutorSessionId]);

  const startNewConversation = () => {
    requestController.current?.controller.abort();
    requestController.current = null;
    activeRequestId.current = null;
    setIsLoading(false);
    setMessages([]);
    setAttachedDocs([]);
    setAttachedImages([]);
    setInputQuery('');
    setTutorSessionId(newTutorSessionId());
  };

  const openConversation = (sessionId: string) => {
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return;
    requestController.current?.controller.abort();
    requestController.current = null;
    activeRequestId.current = null;
    setIsLoading(false);
    setMessages(session.messages);
    setAttachedDocs(documentService.list(ownerId).filter((doc) => session.documentIds.includes(doc.id)));
    setAttachedImages([]);
    setTutorSessionId(session.id);
  };

  const departmentCourses = useMemo(() => taxonomy?.courses
    .filter((course) => !departmentId || course.departmentId === Number(departmentId))
    .sort((a, b) => a.name.localeCompare(b.name)) || [], [taxonomy, departmentId]);
  const selectedCourse = departmentCourses.find((course) => course.id === courseId);
  const selectedDepartment = taxonomy?.departments.find((department) => department.id === departmentId);
  const selectedSubject = selectedCourse?.name || 'No course selected';

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const remaining = Math.max(0, 5 - attachedImages.length - attachedDocs.length);
    if (files.length > remaining) alert('You can attach up to 5 files per message.');
    files.slice(0, remaining).forEach((file) => {
      if (file.size > 10 * 1024 * 1024) {
        alert(`${file.name} is too large. Images must be under 10MB.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => setAttachedImages((prev) => [...prev, {
        base64: reader.result as string,
        mimeType: file.type || 'image/png',
        name: file.name
      }].slice(0, 5));
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const removeAttachedImage = (name: string) => {
    setAttachedImages((prev) => prev.filter((image) => image.name !== name));
  };

  const handleDocSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const remaining = Math.max(0, 5 - attachedImages.length - attachedDocs.length);
    if (files.length > remaining) alert('You can attach up to 5 files per message.');
    const selected = files.slice(0, remaining);
    if (!selected.length) return;
    setDocProcessing(`Processing ${selected.length} file${selected.length === 1 ? '' : 's'}…`);
    try {
      const results = await Promise.all(selected.map((file) => documentService.upload(file, storageService.getProfile()?.id, (stage) => {
        setDocProcessing(stage === 'extracting' ? `Extracting ${file.name}…` : `Processing ${file.name}…`);
      })));
      const docs = results.flatMap((res) => res.document ? [res.document] : []);
      if (docs.length) setAttachedDocs((prev) => [...prev, ...docs.filter((doc) => !prev.some((item) => item.id === doc.id))].slice(0, 5));
      const errors = results.flatMap((res, index) => res.error ? [`${selected[index].name}: ${res.error}`] : []);
      if (errors.length) setDocProcessing(errors.join(' · '));
      else setDocProcessing(`${docs.length} file${docs.length === 1 ? '' : 's'} ready`);
    } catch (err: any) {
      setDocProcessing(err?.message || 'Document processing failed');
    } finally {
      setTimeout(() => setDocProcessing(null), 5000);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const pickFromLibrary = (doc: DocumentItem) => {
    if (attachedImages.length + attachedDocs.length >= 5) {
      setDocProcessing('You can attach up to 5 files per message');
      setTimeout(() => setDocProcessing(null), 3000);
      return;
    }
    setAttachedDocs((prev) => prev.some((item) => item.id === doc.id) ? prev : [...prev, doc]);
    setDocPickerOpen(false);
  };

  const handleSendMessage = async (queryToSend?: string) => {
    const textToSend = (queryToSend || inputQuery).trim();
    if ((!textToSend && !attachedImages.length && !attachedDocs.length) || isLoading) return;
    const requestId = newTutorSessionId();
    const conversationId = tutorSessionId;
    const requestOwnerId = ownerId;
    activeRequestId.current = requestId;

    const currentImages = attachedImages;
    const currentDocs = attachedDocs;
    const defaultPrompt = currentDocs.length
      ? `Please analyze ${currentDocs.map((doc) => `"${doc.name}"`).join(', ')}.`
      : 'Please analyze the attached image/problem.';
    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}`,
      role: 'user',
      content: textToSend || defaultPrompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      imagePreview: currentImages[0]?.base64,
      attachmentNames: [...currentImages.map((image) => image.name), ...currentDocs.map((doc) => doc.name)],
      documentIds: currentDocs.map((doc) => doc.id)
    };

    setInputQuery('');
    setAttachedImages([]);
    if (fileInputRef.current) fileInputRef.current.value = '';

    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);
    learningIntelligence.recordEvent({ studentId: requestOwnerId, eventType: 'ai_tutor_interaction', module: 'ai_tutor', courseId: selectedCourse?.id, topicId: selectedCourse?.name || undefined, metadata: { hasAttachments: Boolean(currentImages.length || currentDocs.length), messageLength: textToSend.length } });

    const retrievedPassages = currentDocs.length
      ? documentService.retrieveForDocuments(currentDocs.map((doc) => doc.id), textToSend || defaultPrompt, 20)
      : [];
    const sourceReferences = Array.from(new Set(retrievedPassages.map((passage) => passage.citation)));
    const sourceContext = retrievedPassages.map((passage) => `${passage.citation}\n${passage.text}`).join('\n\n---\n\n');
    if (currentDocs.length && !retrievedPassages.length) {
      const noEvidence: ChatMessage = {
        id: `msg_ai_${Date.now()}`, role: 'model',
        content: 'I couldn’t find evidence for that question in the attached material, so I can’t answer it from these files. Try a more specific term or ask about a page or slide you can identify.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, noEvidence]);
      setIsLoading(false);
      return;
    }

    // Primary AI streaming path — typing effect as tokens arrive
    if (provider === 'openrouter') {
      const aiId = `msg_ai_${requestId}`;
      const streamMsg: ChatMessage = {
        id: aiId,
        role: 'model',
        content: '',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, streamMsg]);
      try {
        const modeInstruction =
          mode === 'step-by-step' ? 'Solve step by step with clear derivations.' :
          mode === 'code-breakdown' ? 'Focus on code implementation, complexity and edge cases.' :
          mode === 'exam-oriented' ? 'Answer in an exam-focused format with key terms and marks-oriented structure.' :
          'Explain the concept clearly and concisely.';
        const mathAssignment = /\b(?:solve|answer|work\s*out|complete|do)\b.*\b(?:all|every|each|part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b|\b(?:all|every)\s+(?:part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b/i.test(textToSend);
        const profileId = requestOwnerId;
        const learningEvents = learningIntelligence.getEvents().filter((event) => event.studentId === profileId).slice(-80);
        const mastery = learningIntelligence.getMastery().filter((state) => state.classification !== 'insufficient-evidence' && learningEvents.some((event) => event.topicId === state.topicId && (event.eventType === 'question_correct' || event.eventType === 'question_incorrect'))).slice(0, 12);
        const topicCounts = new Map<string, number>();
        learningEvents.filter((event) => event.eventType === 'ai_tutor_interaction' && event.courseId).forEach((event) => {
          const topic = String(event.courseId);
          topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
        });
        const learningContext = [
          mastery.length ? `Recorded topic mastery (based on practice events): ${mastery.map((item) => `${item.topicId}: ${item.classification}`).join('; ')}.` : '',
          topicCounts.size ? `Topics from the student's recent tutor activity: ${Array.from(topicCounts.entries()).sort((a,b) => b[1]-a[1]).slice(0,5).map(([topic,count]) => `${topic} (${count} interactions)`).join(', ')}.` : '',
          `Recent learning activity count: ${learningEvents.length}. Adapt explanations gently to these recorded signals; do not claim to remember unrecorded facts.`
        ].filter(Boolean).join('\n');
        const orMessages = [
          {
            role: 'system' as const,
            content: `You are NEXORA, a friendly, rigorous academic mentor. Department: ${selectedDepartment?.name || 'not selected'}. Current curriculum semester: ${semester || 'not selected'}. Course: ${selectedCourse?.name || 'not selected'}. Do not infer missing academic selections or university-specific exam patterns. ${modeInstruction} Use Markdown with headers, lists, tables and LaTeX math ($...$). Give concise, structured answers and useful verifiable reasoning without private chain-of-thought.\n${learningContext}\n${currentDocs.length ? `For this request, answer only from the retrieved uploaded-document passages. Do not use memory or outside knowledge to fill gaps. If evidence is insufficient, say that plainly. Cite only the exact source labels supplied in the passages; never invent page numbers or labels.\n\n` : ''}`
          },
          ...(currentDocs.length ? [{ role: 'system' as const, content: `Use image-verified mathematical transcription before raw PDF text when they conflict. Never silently guess equation symbols, signs, exponents, coefficients, or variable names. Mark genuinely ambiguous symbols as uncertain, but continue with other readable problems. ${mathAssignment ? 'Identify the requested section, list the numbered questions found, solve each in a manageable order, show derivations, verify by substitution or differentiation where practical, cite each page, and never invent questions. If the requested section cannot be identified, ask which heading or part is intended.' : 'For follow-ups, resolve question numbers from this document and the previous conversation.'}` }] : []),
          ...messages.slice(-6).map((m) => ({
            role: (m.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
            content: m.content
          })),
          {
            role: 'user' as const,
            content: [{ type: 'text' as const, text: (textToSend || defaultPrompt)
              + (currentImages.length ? `\n\nAttached images: ${currentImages.map((image) => image.name).join(', ')}.` : '')
              + (currentDocs.length ? `\n\n--- RETRIEVED UPLOADED DOCUMENT PASSAGES ---\n${sourceContext}\n\nAllowed source labels (cite these exact labels): ${sourceReferences.join(' ; ')}` : '') },
              ...currentImages.map((image) => ({ type: 'image_url' as const, image_url: { url: image.base64 } }))]
          }
        ];
        const controller = new AbortController();
        requestController.current = { controller, conversationId, ownerId: requestOwnerId };
        const { text } = await apiService.openRouterChatStream({
          messages: orMessages,
          userId: requestOwnerId,
          maxTokens: 4096,
          temperature: 0.6,
          signal: controller.signal,
          onToken: (delta) => {
            if (activeRequestId.current !== requestId || tutorSessionId !== conversationId || ownerId !== requestOwnerId) return;
            setMessages((prev) =>
              prev.map((m) => (m.id === aiId ? { ...m, content: m.content + delta } : m))
            );
          }
        });
        if (activeRequestId.current !== requestId || tutorSessionId !== conversationId || ownerId !== requestOwnerId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId
              ? {
                  ...m,
                  content: text || m.content || '_(empty response — the model returned no text. Try rephrasing.)_',
                  followUps: documentFollowUps(currentDocs),
                  documentIds: currentDocs.map((doc) => doc.id),
                  sourceReferences,
                  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                }
              : m
          )
        );
      } catch (err: any) {
        if (controllerAborted(err) || activeRequestId.current !== requestId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId
              ? {
                  ...m,
                  content: m.content || `@NEXORA AI is temporarily unavailable: ${err?.message || 'please try again shortly.'}`
                }
              : m
          )
        );
      } finally {
        if (activeRequestId.current === requestId) {
          requestController.current = null;
          activeRequestId.current = null;
          setIsLoading(false);
        }
      }
      return;
    }

    try {
      // Build conversation history (up to last 6 turns)
      const history = messages.slice(-6).map((m) => ({
        role: m.role,
        text: m.content
      }));

      const res = await apiService.askAiTutor({
        subject: [selectedDepartment?.name, semester ? `Semester ${semester}` : '', selectedCourse?.name].filter(Boolean).join(' · ') || 'No academic course selected',
        question: textToSend || defaultPrompt,
        mode,
        history,
        imageBase64: currentImages[0]?.base64,
        imageMimeType: currentImages[0]?.mimeType,
        sourceContext: currentDocs.length ? sourceContext : undefined,
        sourceReferences: currentDocs.length ? sourceReferences : undefined,
        provider
      });

      // Generate contextual follow-ups
      const dynamicFollowUps = documentFollowUps(currentDocs);

      const aiMsg: ChatMessage = {
        id: `msg_ai_${Date.now()}`,
        role: 'model',
        content: res.text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        followUps: dynamicFollowUps,
        documentIds: currentDocs.map((doc) => doc.id),
        sourceReferences: currentDocs.length ? sourceReferences : undefined
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err: any) {
      const errorMsg: ChatMessage = {
        id: `msg_err_${Date.now()}`,
        role: 'model',
        content: `Error synthesizing response: ${err?.message || 'Server timeout'}. Please verify backend connection.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl flex flex-col h-[740px] shadow-xl overflow-hidden backdrop-blur-md">
      
      {/* Top Header Bar */}
      <div className="p-4 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-slate-100 text-sm">Real AI Study Assistant</h3>
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-[10px] font-mono text-cyan-300 font-semibold uppercase">
                @NEXORA AI
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Multimodal reasoning · Step-by-step problem solver</p>
          </div>
        </div>
        <button type="button" onClick={startNewConversation} className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 text-xs inline-flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5" /> New conversation
        </button>

        {/* Controls: Subject, Mode, Provider Settings */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Study department"
            value={departmentId}
            onChange={(event) => { setDepartmentId(Number(event.target.value) || ''); setCourseId(''); }}
            className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-slate-200 outline-none cursor-pointer focus:border-cyan-400"
          >
            <option value="">Choose department</option>
            {taxonomy?.departments.map((department) => <option key={department.id} value={department.id}>{department.shortName} — {department.name}</option>)}
          </select>
          <select
            aria-label="Study semester"
            value={semester}
            onChange={(event) => setSemester(event.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-slate-200 outline-none cursor-pointer focus:border-cyan-400"
          >
            <option value="">Choose semester</option>
            {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={String(index + 1)}>Semester {index + 1}</option>)}
          </select>
          <select
            aria-label="Study course"
            value={courseId}
            onChange={(event) => setCourseId(Number(event.target.value) || '')}
            disabled={!departmentId || !taxonomy}
            className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-slate-200 outline-none cursor-pointer focus:border-cyan-400 disabled:opacity-50"
          >
            <option value="">Choose course</option>
            {departmentCourses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
          {taxonomyError && <span role="alert" className="text-amber-300">Catalogue: {taxonomyError}</span>}

          <div className="hidden sm:flex items-center gap-1 p-0.5 bg-slate-900 rounded-xl border border-slate-800">
            {[
              { id: 'step-by-step', label: 'Step-by-Step' },
              { id: 'explanation', label: 'Conceptual' },
              { id: 'code-breakdown', label: 'Code' },
              { id: 'exam-oriented', label: 'Exam Focus' }
            ].map((m) => (
              <button
                key={m.id}
                onClick={() => setMode(m.id as any)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  mode === m.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowConfig(!showConfig)}
            className={`p-2 rounded-xl border transition-colors cursor-pointer ${
              showConfig ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            }`}
            title="Automatic AI routing"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
        <p className="w-full text-[10px] text-slate-500">
          Courses load from the selected department’s DIU catalogue. Semester is included as study context; the catalogue does not publish verified course-to-semester mappings.
        </p>
      </div>

      {/* Provider information */}
      {showConfig && (
        <div className="px-4 py-3 bg-slate-950/90 border-b border-slate-800 text-xs text-slate-400 animate-in fade-in duration-150">
          NEXORA automatically routes requests through the available AI services. You do not need to choose a provider or enter a personal API key.
        </div>
      )}

      {sessions.length > 0 && <div className="px-4 py-2 border-b border-slate-800 flex gap-2 overflow-x-auto">{sessions.map((session) => <button key={session.id} type="button" onClick={() => openConversation(session.id)} title={session.title} className={`max-w-48 truncate px-2.5 py-1 rounded-lg text-[10px] border ${session.id === tutorSessionId ? 'border-cyan-500/50 text-cyan-200 bg-cyan-500/10' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}>{session.title || 'New conversation'}</button>)}</div>}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
        {messages.length === 0 && (
          <div className="h-full min-h-48 flex items-center justify-center text-center text-sm text-slate-400">
            Ask @NEXORA AI a study question, or attach a document to discuss.
          </div>
        )}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex items-start gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {msg.role === 'model' && (
              <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-4 h-4 text-cyan-400" />
              </div>
            )}

            <div className="space-y-2 max-w-[88%]">
              {/* Optional user attached image thumbnail */}
              {msg.imagePreview && (
                <div className="p-1 rounded-xl bg-slate-950 border border-slate-800 inline-block overflow-hidden shadow-md">
                  <img
                    src={msg.imagePreview}
                    alt="Problem attachment"
                    className="max-h-48 rounded-lg object-contain"
                  />
                </div>
              )}
              {msg.attachmentNames && msg.attachmentNames.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.attachmentNames.map((name, index) => (
                    <span key={`${name}-${index}`} className="px-2 py-1 rounded-lg bg-slate-950/90 border border-cyan-500/30 text-[10px] text-cyan-100 flex items-center gap-1.5">
                      <FileText className="w-3 h-3" />{name}
                    </span>
                  ))}
                </div>
              )}

              <div
                className={`relative rounded-2xl p-4 sm:p-5 text-xs sm:text-sm leading-relaxed shadow-sm ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-semibold rounded-tr-sm'
                    : 'bg-slate-950/80 border border-slate-800 text-slate-200 rounded-tl-sm whitespace-pre-wrap'
                }`}
              >
                {/* Content */}
                <div>{msg.role === 'model' ? <MathText>{msg.content}</MathText> : msg.content}</div>

                {msg.role === 'model' && msg.sourceReferences?.length ? <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-700/60 pt-2">
                  <span className="w-full text-[10px] font-semibold uppercase tracking-wide text-cyan-300">Sources from your files</span>
                  {msg.sourceReferences.map((reference) => <span key={reference} className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200">{reference}</span>)}
                </div> : null}

                {/* Footer bar */}
                <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-slate-800/60 text-[10px] font-mono">
                  <span className={msg.role === 'user' ? 'text-slate-900/80' : 'text-slate-400'}>
                    {msg.timestamp}{msg.role === 'model' ? ' · @NEXORA AI' : ''}
                  </span>

                  {msg.role === 'model' && (
                    <button
                      onClick={() => copyToClipboard(msg.content, msg.id)}
                      className="p-1 hover:text-cyan-400 text-slate-400 transition-colors cursor-pointer flex items-center gap-1"
                      title="Copy solution text"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                {msg.role === 'model' && msg.content.trim() && <MaterialSavePanel key={msg.id} idempotencyKey={`tutor_${msg.id}`} title={`Study response: ${messages.find((item) => item.id === msg.id && item.role === 'user')?.content.slice(0, 70) || 'Study explanation'}`} subject={selectedSubject} category="Study Guides" description="Saved a response from the AI Study Assistant." fileName={`study_response_${msg.id}.md`} mimeType="text/markdown" content={`# Study response\n\n${msg.content}`} />}
              </div>

              {/* Follow-up question chips */}
              {msg.followUps && msg.followUps.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {msg.followUps.map((q, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleSendMessage(q)}
                      className="px-2.5 py-1 rounded-full bg-slate-950/90 hover:bg-slate-800 border border-cyan-500/20 hover:border-cyan-500/50 text-[11px] text-cyan-300 font-medium transition-colors cursor-pointer text-left shadow-sm"
                    >
                      💬 {q}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {msg.role === 'user' && (
              <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-4 h-4 text-indigo-400" />
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="p-3.5 bg-slate-950/90 border border-slate-800 rounded-2xl rounded-tl-sm text-xs text-cyan-300 flex items-center gap-2.5 shadow-md">
              <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
              <span>Analyzing academic invariants and synthesizing mathematical solution...</span>
            </div>
          </div>
        )}
      </div>

      {/* Image Preview Thumbnail (if attached) */}
      {(attachedImages.length > 0 || attachedDocs.length > 0) && (
        <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex flex-wrap items-center gap-2">
          {attachedImages.map((image) => (
            <div key={image.name} className="flex items-center gap-2 px-2 py-1 rounded-lg bg-slate-900 border border-cyan-500/30 max-w-[220px]">
              <img src={image.base64} alt={image.name} className="w-9 h-9 rounded object-cover" />
              <span className="text-[10px] text-slate-200 truncate">{image.name}</span>
              <button type="button" onClick={() => removeAttachedImage(image.name)} aria-label={`Remove ${image.name}`} className="text-slate-400 hover:text-rose-400 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          {attachedDocs.map((doc) => (
            <div key={doc.id} className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-200 max-w-[220px]">
              <FileText className="w-3 h-3 shrink-0" /><span className="truncate">{doc.name}</span>
              <button type="button" onClick={() => setAttachedDocs((prev) => prev.filter((item) => item.id !== doc.id))} aria-label={`Remove ${doc.name}`} className="hover:text-white cursor-pointer"><X className="w-3 h-3" /></button>
            </div>
          ))}
          <span className="text-[10px] text-slate-500 ml-auto">{attachedImages.length + attachedDocs.length}/5 files</span>
        </div>
      )}

      {/* Input Bar */}
      <div className="p-3 bg-slate-950/90 border-t border-slate-800 flex items-center gap-2">
        {/* Hidden File Input for Image attachments */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleImageSelect}
        />

        {/* Hidden File Input for document attachments */}
        <input ref={docInputRef} type="file" accept=".pdf,.docx,.pptx,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp" multiple className="hidden" onChange={handleDocSelect} />

        <button
          type="button"
          onClick={() => { setLibraryDocs(documentService.list()); setDocPickerOpen(true); }}
          className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
          title="Attach document from library"
        >
          <FileQuestion className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => docInputRef.current?.click()}
          disabled={Boolean(docProcessing)}
          className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          title="Add up to 5 files (PDF/DOCX/PPTX/TXT/MD/images)"
        >
          <FileText className="w-4 h-4" />
        </button>

        {docProcessing && (
          <span className="text-[10px] text-emerald-300 font-mono animate-pulse whitespace-nowrap">{docProcessing}</span>
        )}

        {/* Document library picker */}
        {docPickerOpen && (
          <div className="absolute bottom-20 left-4 right-4 sm:left-auto sm:right-8 sm:w-96 max-h-72 overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl z-20 p-2 space-y-1">
            <div className="text-[10px] font-mono uppercase text-slate-500 px-2 py-1">Your document library</div>
            {libraryDocs.length === 0 && <div className="p-3 text-[11px] text-slate-500 text-center">No documents yet — upload one with the document button.</div>}
            {libraryDocs.map((d) => (
              <button key={d.id} onClick={() => pickFromLibrary(d)} className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-800 text-[11px] text-slate-200 cursor-pointer flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{d.name}</span>
                <span className="ml-auto text-[9px] text-slate-500 shrink-0">{d.pageCount}p</span>
              </button>
            ))}
            <button onClick={() => { setDocPickerOpen(false); docInputRef.current?.click(); }} className="w-full text-center px-3 py-2 rounded-xl text-[11px] text-emerald-400 hover:bg-emerald-500/10 cursor-pointer">+ Upload new document</button>
          </div>
        )}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer shrink-0"
          title="Attach image of problem / circuit / handwriting"
        >
          <Image className="w-4 h-4" />
        </button>

        <input
          type="text"
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSendMessage();
            }
          }}
          placeholder={selectedCourse ? `Ask about ${selectedCourse.name} or your attached document...` : 'Ask NEXORA a study question or attach a document...'}
          className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-xs sm:text-sm text-white placeholder-slate-400 outline-none focus:border-cyan-500 transition-colors"
        />

        <button
          type="button"
          onClick={() => handleSendMessage()}
          disabled={(!inputQuery.trim() && !attachedImages.length && !attachedDocs.length) || isLoading}
          className="p-2.5 bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 rounded-xl transition-all disabled:opacity-50 cursor-pointer shrink-0 shadow-md"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>

    </div>
  );
};
