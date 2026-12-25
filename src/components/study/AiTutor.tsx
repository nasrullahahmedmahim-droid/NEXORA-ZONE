import React, { useEffect, useMemo, useState, useRef } from 'react';
import { apiService } from '../../services/api';
import { storageService } from '../../services/storage';
import { documentService } from '../../services/documents';
import { documentFollowUps } from '../../services/documentContext';
import { newTutorSessionId, readTutorSession, readTutorSessions, writeTutorSessions, upsertTutorSession, TutorChatMessage as ChatMessage } from '../../services/aiTutorSession';
import { learningIntelligence } from '../../services/learningIntelligence';
import { routeTutorRequest } from '../../services/tutorRequestRouting';
import { clearTutorLearningSnapshots, tutorLearningSnapshot } from '../../services/tutorLearningContext';
import { createTutorTrace } from '../../services/tutorPerformance';
import { TutorConnectionError } from '../../services/tutorChatTransport';
import { clearTutorRetrieval, readTutorRetrieval, tutorRetrievalKey, writeTutorRetrieval } from '../../services/tutorRetrievalCache';
import { StudyNoteRenderer } from './StudyNoteRenderer';
import { DocumentItem, QBankTaxonomy } from '../../types';
import { qbankService } from '../../services/qbank';
import { MaterialSavePanel } from './MaterialSavePanel';
import {
  Send,
  Bot,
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
  Plus,
  Square,
  Brain,
  ThumbsUp,
  ThumbsDown
} from 'lucide-react';
import { classifyStudyTask } from '../../services/nali';
import { NaliMemoryPanel } from './NaliMemoryPanel';
import { NexoraLogo } from '../branding/NexoraLogo';

const DEFAULT_STUDENT_AVATAR = '/src/assets/images/avatar_student_diu_1793898201980.jpg';

function controllerAborted(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

type PendingAttachment = { id: string; file: File; previewUrl: string; status: 'selected' | 'preparing' };

function imageMimeForFile(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : null;
}

function fileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(`Could not read ${file.name}.`));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file.slice(0, file.size, imageMimeForFile(file) || file.type));
  });
}

export const AiTutor: React.FC<{ workspaceDocument?: DocumentItem; workspacePage?: number; readingBoundaryPage?: number; initialPrompt?: string; simpleMode?: boolean }> = ({ workspaceDocument, workspacePage, readingBoundaryPage, initialPrompt, simpleMode = false }) => {
  const [ownerId, setOwnerId] = useState(() => storageService.getProfile()?.id || 'guest');
  const ownerIdRef = useRef(ownerId);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState(() => storageService.getProfile()?.avatarUrl || DEFAULT_STUDENT_AVATAR);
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
  const [isPreparingAttachments, setIsPreparingAttachments] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showNaliMemory, setShowNaliMemory] = useState(false);
  const [answerFeedback, setAnswerFeedback] = useState<Record<string, boolean>>({});

  useEffect(() => { if (initialPrompt) setInputQuery(initialPrompt); }, [initialPrompt]);

  // Multimodal image attachment
  const [attachedImages, setAttachedImages] = useState<Array<{ base64: string; mimeType: string; name: string }>>([]);
  // Document attachment (PDF/DOCX/PPTX/TXT/MD/images) — extracted once, reused as AI context
  // These are only the files selected for the next message. Historical
  // attachments stay on their sent messages and are not re-added to composer.
  const [attachedDocs, setAttachedDocs] = useState<DocumentItem[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const pendingAttachmentsRef = useRef<PendingAttachment[]>([]);
  const [docProcessing, setDocProcessing] = useState<string | null>(null);
  const [docPickerOpen, setDocPickerOpen] = useState(false);
  const [libraryDocs, setLibraryDocs] = useState<DocumentItem[]>([]);
  const remoteDocumentRefs = useRef(new Map<string, DocumentItem>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  // Provider choice and credentials stay server-side; students use automatic routing.
  const provider = 'openrouter' as const;
  const [showConfig, setShowConfig] = useState<boolean>(false);

  const [messages, setMessages] = useState<ChatMessage[]>(initialTutorSessions[0]?.messages || []);
  const focusSimpleSessionInitialized = useRef(false);
  const requestController = useRef<{ controller: AbortController; conversationId: string; ownerId: string } | null>(null);
  const activeRequestId = useRef<string | null>(null);
  const sendingRef = useRef(false);
  const interactionVersion = useRef(0);

  useEffect(() => {
    if (!workspaceDocument || workspaceDocument.studentId !== ownerId) return;
    setAttachedDocs((current) => current.some((doc) => doc.id === workspaceDocument.id)
      ? current
      : [...current.filter((doc) => doc.id !== workspaceDocument.id).slice(-4), workspaceDocument]);
  }, [workspaceDocument?.id, workspaceDocument?.studentId, ownerId]);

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
    const profile = storageService.getProfile();
    setProfileAvatarUrl(profile?.id === ownerId ? profile.avatarUrl || DEFAULT_STUDENT_AVATAR : DEFAULT_STUDENT_AVATAR);
  }, [ownerId]);

  useEffect(() => {
    const accountChanged = () => {
      const profile = storageService.getProfile();
      const nextOwner = profile?.id || 'guest';
      // A profile refresh for the current account must not cancel a live answer.
      if (nextOwner === ownerIdRef.current) {
        setProfileAvatarUrl(profile?.avatarUrl || DEFAULT_STUDENT_AVATAR);
        return;
      }
      ownerIdRef.current = nextOwner;
      interactionVersion.current += 1;
      remoteDocumentRefs.current.clear();
      clearTutorRetrieval();
      clearTutorLearningSnapshots();
      requestController.current?.controller.abort();
      requestController.current = null;
      activeRequestId.current = null;
      sendingRef.current = false;
      setIsLoading(false);
      setIsPreparingAttachments(false);
      pendingAttachmentsRef.current.forEach((attachment) => URL.revokeObjectURL(attachment.previewUrl));
      pendingAttachmentsRef.current = [];
      setPendingAttachments([]);
      setOwnerId(nextOwner);
      setProfileAvatarUrl(profile?.avatarUrl || DEFAULT_STUDENT_AVATAR);
    };
    window.addEventListener('nexora:account-data-restored', accountChanged);
    return () => {
      window.removeEventListener('nexora:account-data-restored', accountChanged);
      pendingAttachmentsRef.current.forEach((attachment) => URL.revokeObjectURL(attachment.previewUrl));
      requestController.current?.controller.abort();
    };
  }, []);

  useEffect(() => {
    if (sessionOwner === ownerId) return;
    if (simpleMode) {
      setMessages([]);
      setAttachedDocs([]);
      setAttachedImages([]);
      setTutorSessionId(newTutorSessionId());
      setSessions([]);
      setSessionOwner(ownerId);
      return;
    }
    const ownerSessions = readTutorSessions(window.localStorage, ownerId);
    const session = ownerSessions[0] || readTutorSession(window.localStorage, ownerId);
    setMessages(session.messages);
    setAttachedDocs([]);
    setTutorSessionId(session.id);
    setSessions(ownerSessions);
    setSessionOwner(ownerId);
  }, [ownerId, sessionOwner, simpleMode]);

  useEffect(() => {
    if (!simpleMode || focusSimpleSessionInitialized.current) return;
    focusSimpleSessionInitialized.current = true;
    startNewConversation();
  }, [simpleMode]);

  useEffect(() => {
    if (simpleMode) return;
    let active = true;
    const version = interactionVersion.current;
    apiService.listStudyConversations().then((remote) => {
      if (!active || version !== interactionVersion.current || !remote?.length || storageService.getProfile()?.id !== ownerId) return;
      remoteDocumentRefs.current = new Map(remote.flatMap((item: any) => (item.documents || []).map((doc: DocumentItem) => [doc.id, doc] as const)));
      const remoteSessions = remote.map((item) => ({ id: item.id, title: item.title, updatedAt: item.updatedAt, documentIds: item.documentIds || [], messages: item.messages || [] }));
      const selected = remoteSessions[0];
      writeTutorSessions(window.localStorage, ownerId, remoteSessions);
      setSessions(remoteSessions);
      setTutorSessionId(selected.id);
      setMessages(selected.messages);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [ownerId, simpleMode]);

  useEffect(() => {
    if (sessionOwner !== ownerId) return;
    const timer = window.setTimeout(() => {
      const title = messages.find((message) => message.role === 'user')?.content.slice(0, 72) || 'New conversation';
      const persisted = readTutorSessions(window.localStorage, ownerId);
      const documentIds = Array.from(new Set([...attachedDocs.map((doc) => doc.id), ...messages.flatMap((message) => message.documentIds || [])]));
      const next = upsertTutorSession(persisted, { id: tutorSessionId, messages, documentIds, title, updatedAt: new Date().toISOString() });
      setSessions(next);
      writeTutorSessions(window.localStorage, ownerId, next);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [attachedDocs, messages, ownerId, sessionOwner, tutorSessionId]);

  const startNewConversation = () => {
    interactionVersion.current += 1;
    requestController.current?.controller.abort();
    requestController.current = null;
    activeRequestId.current = null;
    sendingRef.current = false;
    setIsLoading(false);
    setIsPreparingAttachments(false);
    pendingAttachmentsRef.current.forEach((attachment) => URL.revokeObjectURL(attachment.previewUrl));
    pendingAttachmentsRef.current = [];
    setPendingAttachments([]);
    setMessages([]);
    setAttachedDocs([]);
    setAttachedImages([]);
    setInputQuery('');
    setTutorSessionId(newTutorSessionId());
  };

  const openConversation = async (sessionId: string) => {
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return;
    interactionVersion.current += 1;
    requestController.current?.controller.abort();
    requestController.current = null;
    activeRequestId.current = null;
    sendingRef.current = false;
    setIsLoading(false);
    setIsPreparingAttachments(false);
    pendingAttachmentsRef.current.forEach((attachment) => URL.revokeObjectURL(attachment.previewUrl));
    pendingAttachmentsRef.current = [];
    setPendingAttachments([]);
    setMessages(session.messages);
    setAttachedDocs([]);
    setAttachedImages([]);
    setTutorSessionId(session.id);
  };

  const departmentCourses = useMemo(() => taxonomy?.courses
    .filter((course) => !departmentId || course.departmentId === Number(departmentId))
    .sort((a, b) => a.name.localeCompare(b.name)) || [], [taxonomy, departmentId]);
  const selectedCourse = departmentCourses.find((course) => course.id === courseId);
  const selectedDepartment = taxonomy?.departments.find((department) => department.id === departmentId);
  const selectedSubject = selectedCourse?.name || 'No course selected';

  const queueFiles = (files: File[]) => {
    const alreadyAttached = attachedImages.length + attachedDocs.length + pendingAttachmentsRef.current.length;
    const remaining = Math.max(0, 5 - alreadyAttached);
    const notices: string[] = [];
    if (files.length > remaining) notices.push('You can attach up to 5 files per message.');
    const supported = new Set(['pdf', 'docx', 'pptx', 'txt', 'md', 'markdown', 'png', 'jpg', 'jpeg', 'webp']);
    const accepted: PendingAttachment[] = [];
    let imageBytes = pendingAttachmentsRef.current.reduce((sum, item) => sum + (imageMimeForFile(item.file) ? item.file.size : 0), 0);
    imageBytes += attachedImages.reduce((sum, item) => sum + Math.floor((item.base64.split(',')[1]?.length || 0) * 3 / 4), 0);
    for (const file of files.slice(0, remaining)) {
      const extension = file.name.split('.').pop()?.toLowerCase() || '';
      if (!supported.has(extension)) { notices.push(`${file.name}: unsupported file type.`); continue; }
      const imageMime = imageMimeForFile(file);
      if (imageMime && imageBytes + file.size > 20 * 1024 * 1024) { notices.push('Images must total 20 MB or less per message.'); continue; }
      if (pendingAttachmentsRef.current.some((item) => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)
        || accepted.some((item) => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) continue;
      const maxBytes = imageMime ? 10 * 1024 * 1024 : 25 * 1024 * 1024;
      if (imageMime && file.type && file.type !== imageMime && file.type !== 'application/octet-stream') { notices.push(`${file.name}: image type does not match its extension.`); continue; }
      if (file.size <= 0 || file.size > maxBytes) { notices.push(`${file.name}: file must be under ${imageMime ? '10' : '25'} MB.`); continue; }
      accepted.push({ id: newTutorSessionId(), file, previewUrl: URL.createObjectURL(file), status: 'selected' });
      if (imageMime) imageBytes += file.size;
    }
    if (accepted.length) {
      const next = [...pendingAttachmentsRef.current, ...accepted];
      pendingAttachmentsRef.current = next;
      setPendingAttachments(next);
    }
    setDocProcessing(notices.join(' · ') || null);
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    queueFiles(Array.from(e.target.files || []));
    e.target.value = '';
  };

  const removeAttachedImage = (name: string) => {
    setAttachedImages((prev) => prev.filter((image) => image.name !== name));
  };

  const handleDocSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    queueFiles(Array.from(e.target.files || []));
    e.target.value = '';
  };

  const pickFromLibrary = async (doc: DocumentItem) => {
    if (attachedImages.length + attachedDocs.length >= 5) {
      setDocProcessing('You can attach up to 5 files per message');
      setTimeout(() => setDocProcessing(null), 3000);
      return;
    }
    setDocPickerOpen(false);
    try {
      let readyDoc = doc;
      if (storageService.getProfile()?.id && !doc.parsedStructure?.cloudIndexed) {
        setDocProcessing(`Preparing ${doc.name} for secure Study AI attachment…`);
        const indexed = await apiService.indexLegacyStudyDocument(doc);
        if (!indexed) throw new Error('Your sign-in expired. Sign in again, then attach this document.');
        readyDoc = { ...doc, id: indexed.documentId, studentId: storageService.getProfile()?.id, parsedStructure: { ...(doc.parsedStructure || { headings: [] }), extractionStatus: indexed.status as any, cloudIndexed: true } };
        storageService.saveDocuments([readyDoc, ...storageService.getDocuments().filter((item) => item.id !== doc.id && item.id !== readyDoc.id)]);
      }
      setAttachedDocs((prev) => prev.some((item) => item.id === readyDoc.id) ? prev : [...prev, readyDoc]);
      setDocProcessing(`${doc.name} attached to your prompt.`);
      setTimeout(() => setDocProcessing(null), 2500);
    } catch (error: any) {
      setDocProcessing(error?.message || `Could not attach ${doc.name}.`);
    }
  };

  const handleSendMessage = async (queryToSend?: string) => {
    const textToSend = (queryToSend || inputQuery).trim();
    const pendingAtSend = pendingAttachmentsRef.current;
    const lastImageMessage = [...messages].reverse().find((message) => message.role === 'user' && (message.imageAttachmentCount || message.visualAttachments?.length));
    const lastDocumentMessage = [...messages].reverse().find(message => message.role === 'user' && message.documentIds?.length);
    if (lastImageMessage && !lastImageMessage.visualAttachments?.length && !attachedImages.length
      && !pendingAtSend.some((item) => imageMimeForFile(item.file))
      && /\b(image|picture|diagram|graph|chart|figure|screenshot|photo|arrow|illustration)\b/i.test(textToSend)) {
      setDocProcessing('Reattach the image to continue discussing it after reopening this chat.');
      return;
    }
    if ((!textToSend && !attachedImages.length && !attachedDocs.length && !pendingAtSend.length) || isLoading || sendingRef.current) return;
    sendingRef.current = true;
    interactionVersion.current += 1;
    setIsLoading(true);
    const requestId = newTutorSessionId();
    const route = routeTutorRequest({
      text: textToSend,
      hasDocument: attachedDocs.length > 0 || pendingAtSend.some(item => !imageMimeForFile(item.file)),
      hasImage: attachedImages.length > 0 || pendingAtSend.some(item => Boolean(imageMimeForFile(item.file))),
      hasPreviousImage: Boolean(lastImageMessage?.visualAttachments?.length),
      hasPreviousDocument: Boolean(lastDocumentMessage?.documentIds?.length)
    });
    const trace = createTutorTrace(route.intent, requestId);
    trace.mark('classified');
    const conversationId = tutorSessionId;
    const requestOwnerId = ownerId;
    activeRequestId.current = requestId;
    const controller = new AbortController();
    requestController.current = { controller, conversationId, ownerId: requestOwnerId };

    let preparedDocs: DocumentItem[] = [];
    let preparedImages: Array<{ base64: string; mimeType: string; name: string }> = [];
    if (pendingAtSend.length) {
      setIsPreparingAttachments(true);
      const pendingIds = new Set(pendingAtSend.map((attachment) => attachment.id));
      setPendingAttachments((current) => current.map((attachment) => pendingIds.has(attachment.id) ? { ...attachment, status: 'preparing' } : attachment));
      setDocProcessing(`Preparing ${pendingAtSend.length} attachment${pendingAtSend.length === 1 ? '' : 's'} for this message…`);
      try {
        const settled = await Promise.allSettled(pendingAtSend.map(async (attachment) => {
          const mimeType = imageMimeForFile(attachment.file);
          if (mimeType) {
            const base64 = await fileAsDataUrl(attachment.file);
            return { doc: null, image: { base64, mimeType, name: attachment.file.name } };
          }
          const result = await documentService.upload(attachment.file, requestOwnerId, (stage) => {
            if (activeRequestId.current !== requestId || controller.signal.aborted) return;
            setDocProcessing(stage === 'extracting' ? `Extracting ${attachment.file.name}…` : `Preparing ${attachment.file.name}…`);
          });
          if (!result.document || result.error) throw new Error(`${attachment.file.name}: ${result.error || 'could not be processed.'}`);
          return { doc: result.document, image: null };
        }));
        const failed = settled.filter((item): item is PromiseRejectedResult => item.status === 'rejected');
        const successfulIds = new Set(pendingAtSend.filter((_, index) => settled[index].status === 'fulfilled').map(item => item.id));
        if (!successfulIds.size && failed.length) throw failed[0].reason;
        const prepared = settled.flatMap(item => item.status === 'fulfilled' ? [item.value] : []);
        if (activeRequestId.current !== requestId || controller.signal.aborted || tutorSessionId !== conversationId || ownerId !== requestOwnerId) return;
        preparedDocs = prepared.flatMap((item) => item.doc ? [item.doc] : []);
        preparedImages = prepared.flatMap((item) => item.image ? [item.image] : []);
        setAttachedDocs((current) => [...current.filter((doc) => !preparedDocs.some((ready) => ready.id === doc.id)), ...preparedDocs].slice(-5));
        setAttachedImages((current) => [...current, ...preparedImages].slice(-5));
        const remaining = pendingAttachmentsRef.current.filter((attachment) => !successfulIds.has(attachment.id)).map(attachment => ({ ...attachment, status: 'selected' as const }));
        pendingAtSend.filter(attachment => successfulIds.has(attachment.id)).forEach((attachment) => URL.revokeObjectURL(attachment.previewUrl));
        pendingAttachmentsRef.current = remaining;
        setPendingAttachments(remaining);
        setDocProcessing(failed.length ? `${failed.length} attachment(s) could not be prepared and remain attached for retry. Other attachments will be sent.` : null);
        setIsPreparingAttachments(false);
      } catch (error: any) {
        trace.finish('failed');
        if (activeRequestId.current !== requestId) return;
        setPendingAttachments((current) => current.map((attachment) => pendingIds.has(attachment.id) ? { ...attachment, status: 'selected' } : attachment));
        setDocProcessing(error?.message || 'Attachment preparation failed. Your files are still attached; try sending again.');
        setIsLoading(false);
        setIsPreparingAttachments(false);
        activeRequestId.current = null;
        if (requestController.current?.controller === controller) requestController.current = null;
        sendingRef.current = false;
        return;
      }
    }
    const currentImages = [...attachedImages, ...preparedImages];
    const retryImages = currentImages.length ? currentImages : route.usePreviousImage ? lastImageMessage?.visualAttachments || [] : [];
    const newlyAttachedDocs = [...attachedDocs.filter((doc) => !preparedDocs.some((ready) => ready.id === doc.id)), ...preparedDocs];
    const previousIds = route.usePreviousDocument ? lastDocumentMessage?.documentIds || [] : [];
    const localDocs = previousIds.length ? documentService.list(requestOwnerId) : [];
    const previousDocs = previousIds.flatMap(id => {
      const doc = localDocs.find(item => item.id === id) || remoteDocumentRefs.current.get(id);
      return doc ? [doc] : [];
    });
    if (previousIds.length && previousDocs.length !== previousIds.length) {
      setDocProcessing('The previous document is not available locally. Select it from the library or attach it again.');
      setIsLoading(false);
      setIsPreparingAttachments(false);
      activeRequestId.current = null;
      requestController.current = null;
      sendingRef.current = false;
      trace.finish('failed');
      return;
    }
    const currentDocs = [...newlyAttachedDocs, ...previousDocs];
    trace.mark('attachmentsPrepared');
    const defaultPrompt = currentDocs.length
      ? `Please analyze ${currentDocs.map((doc) => `"${doc.name}"${workspaceDocument?.id === doc.id && workspacePage ? ` at page ${workspacePage}` : ''}`).join(', ')}.`
      : 'Please analyze the attached image/problem.';
    const userMsg: ChatMessage = {
      id: newTutorSessionId(),
      role: 'user',
      content: textToSend || defaultPrompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      imagePreview: currentImages[0]?.base64,
      imageAttachmentCount: currentImages.length || undefined,
      visualAttachments: currentImages.length ? currentImages : undefined,
      attachmentNames: Array.from(new Set([...currentImages.map((image) => image.name), ...currentDocs.map((doc) => doc.name)])),
      documentIds: currentDocs.map((doc) => doc.id)
    };

    // Show the submitted prompt immediately. Ownership, retrieval, and save
    // still gate generation; a failed preparation removes this optimistic row.
    setMessages((prev) => [...prev, userMsg]);
    setInputQuery('');
    setIsLoading(true);
    const restoreDraft = (message: string) => {
      trace.finish('failed');
      if (activeRequestId.current !== requestId) return;
      setMessages((prev) => prev.filter((item) => item.id !== userMsg.id));
      setInputQuery((current) => current || textToSend);
      setDocProcessing(message);
      setIsLoading(false);
      activeRequestId.current = null;
      if (requestController.current?.controller === controller) requestController.current = null;
      sendingRef.current = false;
    };

    let retrievedPassages: Awaited<ReturnType<typeof documentService.retrieveForDocuments>> = [];
    if (currentDocs.length) {
      try {
        if (newlyAttachedDocs.length) {
          const attached = await apiService.attachStudyDocuments(conversationId, newlyAttachedDocs.map((doc) => doc.id), userMsg.content.slice(0, 72), controller.signal);
          if (storageService.getProfile()?.id && !attached) throw new Error('Sign in again to attach these documents to this conversation.');
        }
        const workspacePageHint = workspaceDocument && workspacePage ? ` ${workspaceDocument.name} page ${workspacePage}` : '';
        const retrievalQuery = `${textToSend || defaultPrompt}${workspacePageHint}`;
        const boundary = workspaceDocument && readingBoundaryPage != null ? { documentId: workspaceDocument.id, pageNumber: readingBoundaryPage } : undefined;
        const cacheKey = tutorRetrievalKey(requestOwnerId, conversationId, currentDocs, retrievalQuery, boundary);
        const cached = readTutorRetrieval(cacheKey);
        trace.mark(cached ? 'retrievalCacheHit' : 'retrievalStarted');
        const cloudPassages = cached ?? await apiService.retrieveStudyContext(currentDocs.map((doc) => doc.id), retrievalQuery, conversationId, controller.signal, boundary);
        if (!cached && cloudPassages && !controller.signal.aborted) writeTutorRetrieval(cacheKey, cloudPassages);
        if (activeRequestId.current !== requestId || controller.signal.aborted) return;
        retrievedPassages = cloudPassages === null
          ? documentService.retrieveForDocuments(currentDocs.map((doc) => doc.id), retrievalQuery, 20, boundary)
          : cloudPassages;
        // An empty array is an authoritative result (the query may not match).
        // Do not silently substitute a broad summary and claim it answered the question.
      } catch (error: any) {
        restoreDraft(controllerAborted(error) ? 'Preparation stopped. Your prompt and attachments are ready to retry.' : error?.message || 'The attached documents could not be retrieved.');
        // Keep both the prompt and attachments in the composer so the student
        // can retry after the ownership or service problem is fixed.
        return;
      }
    }
    const sourceReferences = Array.from(new Set(retrievedPassages.map((passage) => passage.citation)));
    const sourceContext = retrievedPassages.map((passage) => `${passage.citation}\n${passage.text}`).join('\n\n---\n\n');
    if (currentDocs.length && !retrievedPassages.length) {
      restoreDraft('No matching passage was found in the attached document. Refine the question or ask for a document overview. Your prompt and attachment are still here.');
      return;
    }

    // Persist only after attachment ownership and retrieval both succeed. This
    // prevents a failed attachment from becoming a detached message in history.
    const userSave = apiService.saveStudyMessage({ conversationId, messageId: userMsg.id, role: 'user', content: userMsg.content, attachmentIds: newlyAttachedDocs.map((doc) => doc.id), title: userMsg.content.slice(0, 72) }, newlyAttachedDocs.length ? controller.signal : undefined);
    try {
      // Documents require the saved attachment relationship. Ordinary chat can
      // generate while its history write is in flight.
      if (newlyAttachedDocs.length) {
        const saved = await userSave;
        if (storageService.getProfile()?.id && !saved) throw new Error('Sign in again to save this conversation and its attachments.');
      }
    } catch (error: any) {
      restoreDraft(controllerAborted(error) ? 'Preparation stopped. Your prompt and attachments are ready to retry.' : error?.message || 'The message and its attachments could not be saved. Your draft is still available.');
      return;
    }
    const savedUser = userSave.catch(() => false);
    trace.mark('historySaveStarted');
    if (!newlyAttachedDocs.length) void savedUser.then(saved => {
      if (!saved && requestOwnerId !== 'guest') setDocProcessing('Your answer can continue, but the message could not be saved to Study AI history.');
    });
    const saveAssistant = (messageId: string, content: string) => {
      void savedUser.then(saved => {
        if (!saved || (storageService.getProfile()?.id || 'guest') !== requestOwnerId) return;
        return apiService.saveStudyMessage({ conversationId, messageId, role: 'assistant', content, title: textToSend.slice(0, 72) });
      }).catch(() => setDocProcessing('The answer is shown, but could not be saved to your Study AI history.'));
    };

    setAttachedImages([]);
    setAttachedDocs([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    learningIntelligence.recordEvent({ studentId: requestOwnerId, eventType: 'ai_tutor_interaction', module: 'ai_tutor', courseId: selectedCourse?.id, topicId: selectedCourse?.name || undefined, metadata: { hasAttachments: Boolean(currentImages.length || currentDocs.length), messageLength: textToSend.length } });

    // Primary AI streaming path — typing effect as tokens arrive
    if (provider === 'openrouter') {
      const aiId = newTutorSessionId();
      const streamMsg: ChatMessage = {
        id: aiId,
        role: 'model',
        content: '',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, streamMsg]);
      let receivedText = false;
      let streamedText = '';
      try {
        const modeInstruction =
          route.intent === 'greeting' || route.intent === 'casual' ? 'Respond briefly and naturally.' :
          mode === 'step-by-step' ? 'Solve step by step with clear derivations.' :
          mode === 'code-breakdown' ? 'Focus on code implementation, complexity and edge cases.' :
          mode === 'exam-oriented' ? 'Answer in an exam-focused format with key terms and marks-oriented structure.' :
          'Explain the concept clearly and concisely.';
        const mathAssignment = /\b(?:solve|answer|work\s*out|complete|do)\b.*\b(?:all|every|each|part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b|\b(?:all|every)\s+(?:part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b/i.test(textToSend);
        const persistentSignals = route.useLearningSnapshot
          ? tutorLearningSnapshot(requestOwnerId, textToSend, selectedCourse?.id ? String(selectedCourse.id) : undefined, selectedCourse?.name || undefined)
          : { events: [], mastery: [], memories: [] };
        trace.mark('contextReady');
        const learningEvents = persistentSignals.events.slice(-120);
        const taskType = classifyStudyTask(textToSend, currentDocs.length > 0, currentImages.length > 0);
        const persistentMemories = persistentSignals.memories;
        const mastery = persistentSignals.mastery.filter((state) => state.classification !== 'insufficient-evidence').slice(0, 12);
        const mistakeCounts = new Map<string, number>();
        learningEvents.filter((event) => event.eventType === 'question_incorrect' || event.metadata?.correct === false).forEach((event) => {
          const topic = event.topicId || (event.metadata?.topicLabel ? String(event.metadata.topicLabel) : '');
          if (topic) mistakeCounts.set(topic, (mistakeCounts.get(topic) || 0) + 1);
        });
        const topicCounts = new Map<string, number>();
        learningEvents.filter((event) => event.eventType === 'ai_tutor_interaction' && event.courseId).forEach((event) => {
          const topic = String(event.courseId);
          topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
        });
        const learningContext = [
          `Classified study task: ${taskType}. Match the explanation format to this task without assuming unverified mastery.`,
          mastery.length ? `Recorded topic mastery (based on practice events): ${mastery.map((item) => `${item.topicId}: ${item.classification}`).join('; ')}.` : '',
          mistakeCounts.size ? `Recorded repeated mistake signals (counts only; do not infer the exact misconception): ${Array.from(mistakeCounts.entries()).sort((a,b) => b[1]-a[1]).slice(0,5).map(([topic,count]) => `${topic} (${count})`).join(', ')}.` : '',
          topicCounts.size ? `Topics from the student's recent tutor activity: ${Array.from(topicCounts.entries()).sort((a,b) => b[1]-a[1]).slice(0,5).map(([topic,count]) => `${topic} (${count} interactions)`).join(', ')}.` : '',
          persistentMemories.length ? `Student-controlled saved learning memories (use only if relevant; they may have been edited by the student): ${persistentMemories.map((memory) => `[${memory.memory_type}; confidence ${memory.confidence.toFixed(2)}] ${memory.content}`).join(' | ').slice(0, 1800)}.` : '',
          route.useLearningSnapshot ? `Recent learning activity count: ${learningEvents.length}. Adapt explanations gently to these recorded signals; do not claim to remember unrecorded facts.` : ''
        ].filter(Boolean).join('\n');
        // Resend the latest image set on follow-ups while this chat is active.
        // Images are kept in memory and never included in browser session storage.
        const contextImages = currentImages.length ? currentImages
          : route.usePreviousImage ? lastImageMessage?.visualAttachments || [] : [];
        const orMessages = [
          {
            role: 'system' as const,
            content: route.intent === 'greeting' || route.intent === 'casual'
              ? 'You are NEXORA, a friendly study assistant. Respond naturally and briefly to the user.'
              : `You are NEXORA, a warm, rigorous study coach who helps students build lasting learning habits. Do not assume the student's course, semester, or department unless the user states it in the conversation. Answer the actual question directly before adding coaching. ${modeInstruction} Use clear Markdown and correct LaTeX math. Give enough detail to teach the concept: define important terms, show reasoning and steps, and include an example or check when it helps. Scale the answer to the request; do not pad or omit necessary explanation. Prefer active recall, spaced practice, and small achievable next steps over long passive study plans. Encourage effort specifically and kindly, without guilt, pressure, fake praise, or generic motivational filler. Adapt gently to the recorded learning signals below; never pretend to know a personal habit or result that was not recorded. Do not reveal private chain-of-thought; give the student useful reasoning and verifiable steps.\n${learningContext}\n${currentDocs.length ? `For this request, answer from the supplied uploaded-document passages. Do not claim the document lacks evidence solely because a keyword search missed it. If the supplied passages are insufficient, say what information is missing. Cite only the exact source labels supplied; never invent locations.\n\n` : ''}`
          },
          ...(currentDocs.length ? [{ role: 'system' as const, content: `Use image-verified mathematical transcription before raw PDF text when they conflict. Never silently guess equation symbols, signs, exponents, coefficients, or variable names. Mark genuinely ambiguous symbols as uncertain, but continue with other readable problems. ${mathAssignment ? 'Identify the requested section, list the numbered questions found, solve each in a manageable order, show derivations, verify by substitution or differentiation where practical, cite each page, and never invent questions. If the requested section cannot be identified, ask which heading or part is intended.' : 'For follow-ups, resolve question numbers from this document and the previous conversation.'}` }] : []),
          ...messages.slice(-route.historyMessages).map((m) => ({
            role: (m.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
            content: m.content
          })),
          {
            role: 'user' as const,
            content: [{ type: 'text' as const, text: (textToSend || defaultPrompt)
              + (contextImages.length ? `\n\n${currentImages.length ? 'Attached images' : 'Images from the previous image question'}: ${contextImages.map((image) => image.name).join(', ')}.` : '')
              + (currentDocs.length ? `\n\n--- RETRIEVED UPLOADED DOCUMENT PASSAGES ---\n${sourceContext}\n\nAllowed source labels (cite these exact labels): ${sourceReferences.join(' ; ')}` : '') },
              ...contextImages.map((image) => ({ type: 'image_url' as const, image_url: { url: image.base64 } }))]
          }
        ];
        trace.mark('generationStarted');
        const { text } = await apiService.openRouterChatStream({
          messages: orMessages,
          userId: requestOwnerId,
          maxTokens: route.intent === 'greeting' || route.intent === 'casual' ? 256 : 8192,
          temperature: 0.6,
          signal: controller.signal,
          requestId,
          onToken: (delta) => {
            if (activeRequestId.current !== requestId || tutorSessionId !== conversationId || ownerId !== requestOwnerId) return;
            receivedText = true;
            trace.mark('firstToken');
            streamedText += delta;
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
        saveAssistant(aiId, text || streamMsg.content || '_(empty response — the model returned no text. Try rephrasing.)_');
        trace.finish('complete');
      } catch (err: any) {
        trace.finish(controller.signal.aborted ? 'cancelled' : 'failed');
        if (activeRequestId.current !== requestId) return;
        if (controller.signal.aborted || controllerAborted(err)) {
          setMessages(prev => prev.map(message => message.id === aiId ? {
            ...message,
            content: streamedText.trim() ? streamedText + '\n\n_Generation stopped._' : 'Generation stopped. You can ask again when ready.'
          } : message));
          return;
        }
        if (streamedText.trim()) {
          saveAssistant(aiId, streamedText);
        }
        if (retryImages.length && !receivedText) {
          setAttachedImages((current) => [...retryImages.filter((image) => !current.some((item) => item.base64 === image.base64)), ...current].slice(-5));
          setAttachedDocs(current => [...newlyAttachedDocs.filter(doc => !current.some(item => item.id === doc.id)), ...current].slice(-5));
          setInputQuery((current) => current || textToSend);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId
              ? {
                  ...m,
                  followUps: receivedText ? ['Continue the previous answer from its last sentence. Do not repeat earlier sections.'] : m.followUps,
                  content: receivedText && m.content ? m.content + '\n\n_The answer was interrupted. You can continue below._' : (retryImages.length
                    ? `The image request could not be completed. Your image and prompt are ready in the composer for a retry. ${err instanceof TutorConnectionError ? err.message : err?.message || 'Please try again.'}`
                    : `@NEXORA AI is temporarily unavailable: ${err?.message || 'please try again shortly.'}`)
                }
              : m
          )
        );
      } finally {
        if (activeRequestId.current === requestId) {
          requestController.current = null;
          activeRequestId.current = null;
          setIsLoading(false);
          sendingRef.current = false;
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
        subject: simpleMode ? 'No academic course selected' : [selectedDepartment?.name, semester ? `Semester ${semester}` : '', selectedCourse?.name].filter(Boolean).join(' · ') || 'No academic course selected',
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
        id: newTutorSessionId(),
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
      sendingRef.current = false;
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        if (!isLoading) queueFiles(Array.from(event.dataTransfer.files));
      }}
      className="bg-slate-900/55 border border-slate-800/80 rounded-3xl flex min-h-[30rem] h-[min(82dvh,740px)] min-w-0 flex-col shadow-xl overflow-hidden backdrop-blur-md">
      
      {/* Top Header Bar */}
      <div className="p-4 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-slate-100 text-sm">{simpleMode ? 'AI Study Helper' : 'Real AI Study Assistant'}</h3>
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-[10px] font-mono text-cyan-300 font-semibold uppercase">
                @NEXORA AI
              </span>
            </div>
            <p className="text-[11px] text-slate-400">{simpleMode ? 'Ask a question, paste text, or attach a document or image.' : 'Multimodal reasoning · Step-by-step problem solver'}</p>
          </div>
        </div>
        <button type="button" onClick={() => setShowNaliMemory(true)} className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 text-xs inline-flex items-center gap-1.5" title="Review or remove your saved learning memories">
          <Brain className="w-3.5 h-3.5" /> My learning memories
        </button>
        <button type="button" onClick={startNewConversation} className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 text-xs inline-flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5" /> New conversation
        </button>

        {/* Controls: Subject, Mode, Provider Settings */}
        {!simpleMode && <div className="flex flex-wrap items-center gap-2 text-xs">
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
        </div>}
        {!simpleMode && <p className="w-full text-[10px] text-slate-500">
          Courses load from the selected department’s DIU catalogue. Semester is included as study context; the catalogue does not publish verified course-to-semester mappings.
        </p>}
        </div>

      {/* Provider information */}
      {showConfig && (
        <div className="px-4 py-3 bg-slate-950/90 border-b border-slate-800 text-xs text-slate-400 animate-in fade-in duration-150">
          NEXORA automatically routes requests through the available AI services. You do not need to choose a provider or enter a personal API key.
        </div>
      )}

      {!simpleMode && sessions.length > 0 && <div className="px-4 py-2 border-b border-slate-800 flex gap-2 overflow-x-auto">{sessions.map((session) => <button key={session.id} type="button" onClick={() => openConversation(session.id)} title={session.title} className={`max-w-48 truncate px-2.5 py-1 rounded-lg text-[10px] border ${session.id === tutorSessionId ? 'border-cyan-500/50 text-cyan-200 bg-cyan-500/10' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}>{session.title || 'New conversation'}</button>)}</div>}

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
              <div className="mt-0.5 flex w-8 shrink-0 flex-col items-center gap-1">
                <div className="grid h-8 w-8 place-items-center overflow-hidden rounded-full border border-cyan-500/30 bg-cyan-500/10">
                  <NexoraLogo size="sm" showWordmark={false} className="[&>div:first-child]:h-7 [&>div:first-child]:w-7" />
                </div>
                <span className="text-center text-[8px] font-semibold leading-tight text-cyan-300">NEXORA AI</span>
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
                    onError={(event) => { event.currentTarget.style.display = 'none'; const fallback = event.currentTarget.parentElement?.querySelector('[data-image-fallback]'); if (fallback) fallback.classList.remove('hidden'); }}
                  />
                  <p data-image-fallback className="hidden px-3 py-2 text-xs text-amber-200">This image preview could not be loaded.</p>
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
              {!!msg.imageAttachmentCount && !msg.visualAttachments?.length && <p className="text-[10px] text-amber-300">Reattach this image to discuss it again.</p>}

              <div
                className={`relative rounded-2xl p-4 sm:p-5 text-xs sm:text-sm leading-relaxed shadow-sm ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-semibold rounded-tr-sm'
                    : 'bg-slate-950/80 border border-slate-800 text-slate-200 rounded-tl-sm whitespace-pre-wrap'
                }`}
              >
                {/* Content */}
                <div>{msg.role === 'model' ? <StudyNoteRenderer content={msg.content} streaming={isLoading && msg.id === messages[messages.length - 1]?.id} /> : msg.content}</div>

                {msg.role === 'model' && msg.sourceReferences?.length ? <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-700/60 pt-2">
                  <span className="w-full text-[10px] font-semibold uppercase tracking-wide text-cyan-300">Sources from your files</span>
                  {msg.sourceReferences.map((reference) => <span key={reference} className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200">{reference}</span>)}
                </div> : null}

                {/* Footer bar */}
                <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-slate-800/60 text-[10px] font-mono">
                  <span className={msg.role === 'user' ? 'text-slate-900/80' : 'text-slate-400'}>
                    {msg.timestamp}{msg.role === 'model' ? ' · NEXORA AI' : ''}
                  </span>

                  {msg.role === 'model' && (
                    <div className="flex items-center gap-2">
                    <span className="mr-1 flex items-center gap-1">
                      <button type="button" disabled={answerFeedback[msg.id] !== undefined} onClick={() => { setAnswerFeedback((current) => ({ ...current, [msg.id]: true })); learningIntelligence.recordEvent({ studentId: ownerId, eventType: 'answer_feedback', module: 'tutor', relatedResourceId: msg.id, idempotencyKey: `tutor-feedback:${tutorSessionId}:${msg.id}`, courseId: selectedCourse?.id, topicId: selectedCourse?.name || undefined, metadata: { helpful: true } }); }} className={`rounded p-1 ${answerFeedback[msg.id] === true ? 'text-emerald-300' : 'text-slate-500 hover:text-emerald-300'}`} title="This answer was helpful" aria-label="Mark answer helpful"><ThumbsUp className="h-3.5 w-3.5" /></button>
                      <button type="button" disabled={answerFeedback[msg.id] !== undefined} onClick={() => { setAnswerFeedback((current) => ({ ...current, [msg.id]: false })); learningIntelligence.recordEvent({ studentId: ownerId, eventType: 'answer_feedback', module: 'tutor', relatedResourceId: msg.id, idempotencyKey: `tutor-feedback:${tutorSessionId}:${msg.id}`, courseId: selectedCourse?.id, topicId: selectedCourse?.name || undefined, metadata: { helpful: false } }); }} className={`rounded p-1 ${answerFeedback[msg.id] === false ? 'text-rose-300' : 'text-slate-500 hover:text-rose-300'}`} title="This answer needs improvement" aria-label="Mark answer unhelpful"><ThumbsDown className="h-3.5 w-3.5" /></button>
                    </span>
                    {(() => {
                      const messageIndex = messages.findIndex((item) => item.id === msg.id);
                      const previousUser = [...messages.slice(0, messageIndex)].reverse().find((item) => item.role === 'user');
                      return previousUser ? <button type="button" disabled={isLoading} onClick={() => void handleSendMessage(previousUser.content)} className="p-1 hover:text-cyan-400 text-slate-400 disabled:opacity-40 flex items-center gap-1" title="Regenerate answer"><RefreshCw className="w-3.5 h-3.5" /><span>Regenerate</span></button> : null;
                    })()}
                    <button
                      type="button"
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
                    </div>
                  )}
                </div>
                {msg.role === 'model' && msg.content.trim() && <MaterialSavePanel key={msg.id} autoSave={false} idempotencyKey={`tutor_${msg.id}`} title={`Study response: ${messages.find((item) => item.id === msg.id && item.role === 'user')?.content.slice(0, 70) || 'Study explanation'}`} subject={selectedSubject} category="Study Guides" description="Saved a response from the AI Study Assistant." fileName={`study_response_${msg.id}.md`} mimeType="text/markdown" content={`# Study response\n\n${msg.content}`} />}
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
              <div className="mt-0.5 h-8 w-8 shrink-0 overflow-hidden rounded-full border border-cyan-500/30 bg-slate-900">
                <img
                  src={profileAvatarUrl || DEFAULT_STUDENT_AVATAR}
                  alt="Your account"
                  className="h-full w-full object-cover"
                  onError={(event) => {
                    if (event.currentTarget.src !== new URL(DEFAULT_STUDENT_AVATAR, window.location.origin).href) {
                      event.currentTarget.src = DEFAULT_STUDENT_AVATAR;
                    }
                  }}
                />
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
              <span>{isPreparingAttachments ? 'Preparing your selected attachments…' : 'Analyzing academic invariants and synthesizing mathematical solution...'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Image Preview Thumbnail (if attached) */}
      {(attachedImages.length > 0 || attachedDocs.length > 0 || pendingAttachments.length > 0) && (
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
          {pendingAttachments.map((attachment) => (
            <div key={attachment.id} className="flex items-center gap-2 px-2 py-1 rounded-lg bg-slate-900 border border-cyan-500/30 max-w-[240px]">
              {imageMimeForFile(attachment.file) ? <img src={attachment.previewUrl} alt="" className="w-9 h-9 rounded object-cover" /> : <FileText className="w-4 h-4 shrink-0 text-cyan-300" />}
              <span className="min-w-0"><span className="block text-[10px] text-slate-200 truncate">{attachment.file.name}</span><span className="block text-[9px] text-slate-500">{(attachment.file.size / 1024).toFixed(0)} KB · {attachment.status === 'preparing' ? 'Preparing…' : (attachment.file.name.split('.').pop() || 'file').toUpperCase()}</span></span>
              <button type="button" disabled={isLoading} onClick={() => { const next = pendingAttachmentsRef.current.filter((item) => item.id !== attachment.id); pendingAttachmentsRef.current = next; setPendingAttachments(next); URL.revokeObjectURL(attachment.previewUrl); }} aria-label={`Remove ${attachment.file.name}`} className="text-slate-400 hover:text-rose-400 disabled:opacity-40"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <span className="text-[10px] text-slate-500 ml-auto">{attachedImages.length + attachedDocs.length + pendingAttachments.length}/5 files</span>
        </div>
      )}

      {/* Input Bar */}
      <form className="p-3 bg-slate-950/90 border-t border-slate-800 flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (!isLoading) void handleSendMessage(); }}>
        {/* Hidden File Input for Image attachments */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp"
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
          disabled={isLoading}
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
          disabled={isLoading}
          className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          title="Attach image of problem / circuit / handwriting"
        >
          <Image className="w-4 h-4" />
        </button>

        <textarea
          rows={2}
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!isLoading) void handleSendMessage();
            }
          }}
          placeholder={selectedCourse ? `Ask about ${selectedCourse.name} or your attached document...` : 'Ask NEXORA a study question or attach a document...'}
          className="flex-1 min-h-11 max-h-40 resize-y bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-xs sm:text-sm text-white placeholder-slate-400 outline-none focus:border-cyan-500 transition-colors"
        />

        {isLoading && <button type="button" disabled={isPreparingAttachments} onClick={() => { requestController.current?.controller.abort(); }} className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 disabled:opacity-40" title={isPreparingAttachments ? 'Preparing selected attachments' : 'Stop generation'} aria-label="Stop generation"><Square className="w-4 h-4" /></button>}

        <button
          type="submit"
          disabled={(!inputQuery.trim() && !attachedImages.length && !attachedDocs.length && !pendingAttachments.length) || isLoading}
          className="p-2.5 bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 rounded-xl transition-all disabled:opacity-50 cursor-pointer shrink-0 shadow-md"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>

      <NaliMemoryPanel open={showNaliMemory} onClose={() => setShowNaliMemory(false)} />

    </div>
  );
};
