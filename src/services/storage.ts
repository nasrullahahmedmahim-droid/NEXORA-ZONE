import { UserProfile, Course, StudySession, Flashcard, StudyNote, DocumentItem, Conversation, MessageItem, ExamAttempt, LearningRoadmap, RoutineSelection, PersonalExam, StudyBlock, AcademicProfile, SolvedPaperRecord } from '../types';

const STORAGE_KEYS = {
  USER_PROFILE: 'nexora_user_profile',
  COURSES: 'nexora_diu_courses',
  STUDY_SESSIONS: 'nexora_study_sessions',
  FLASHCARDS: 'nexora_flashcards',
  NOTES: 'nexora_study_notes',
  DOCUMENTS: 'nexora_documents',
  EXAMS: 'nexora_exams',
  ROADMAPS: 'nexora_roadmaps',
  CONVERSATIONS: 'nexora_conversations',
  MESSAGES: 'nexora_messages',
  THEME: 'nexora_theme',
  INTRO_SEEN: 'nexora_intro_seen',
  ROUTINE_PREFS: 'nexora_diu_routine',
  PERSONAL_EXAMS: 'nexora_personal_exams',
  STUDY_BLOCKS: 'nexora_study_blocks',
  QBANK_BOOKMARKS: 'nexora_qbank_bookmarks',
  QBANK_RECENTS: 'nexora_qbank_recents',
  ACADEMIC_PROFILE: 'nexora_academic_profile',
  QBANK_SOLVED: 'nexora_qbank_solved'
};

/** Per-student storage key so personal data stays associated with the signed-in account. */
function userScopedKey(base: string, userId?: string): string {
  return userId ? `${base}_${userId}` : base;
}

let suppressDriveBackupEvents = false;
function notifyDriveBackupNeeded(): void {
  if (!suppressDriveBackupEvents && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexora:backup-needed'));
  }
}


export const DEFAULT_PROFILE: UserProfile = {
  id: 'guest',
  email: '',
  displayName: 'Guest Student',
  studentId: '',
  department: '',
  university: 'Daffodil International University',
  batch: '',
  bio: '',
  avatarUrl: '',
  theme: 'dark',
  createdAt: new Date().toISOString(),
  stats: {
    totalStudyMinutes: 0,
    studyStreakDays: 0,
    completedTopics: 0,
    quizzesCompleted: 0,
    bestQuizScore: 0,
    chessRating: 0,
    chessWins: 0,
    typingBestWpm: 0,
    memoryBestMoves: 0
  }
};

export const INITIAL_FLASHCARDS: Flashcard[] = [
  {
    id: 'fc-1',
    subject: 'Algorithms',
    topic: 'Graph Theory',
    front: "What is the time complexity of Dijkstra's algorithm implemented with a Min-Heap (priority queue)?",
    back: "O((V + E) log V), where V is the number of vertices and E is the number of edges.",
    difficulty: 'medium',
    status: 'learning',
    repetitions: 2
  },
  {
    id: 'fc-2',
    subject: 'Data Structures',
    topic: 'Trees',
    front: "What distinguishes an AVL tree from an ordinary Binary Search Tree (BST)?",
    back: "An AVL tree is strictly height-balanced: for every node, the heights of left and right subtrees differ by at most 1 (balance factor in {-1, 0, 1}), guaranteeing O(log N) operations.",
    difficulty: 'easy',
    status: 'mastered',
    repetitions: 4
  },
  {
    id: 'fc-3',
    subject: 'Operating Systems',
    topic: 'Deadlock',
    front: "State the four Coffman conditions necessary for a system deadlock to occur.",
    back: "1. Mutual Exclusion\n2. Hold and Wait\n3. No Preemption\n4. Circular Wait",
    difficulty: 'medium',
    status: 'new',
    repetitions: 0
  },
  {
    id: 'fc-4',
    subject: 'C Programming',
    topic: 'Pointers',
    front: "What is the difference between malloc() and calloc() in standard C?",
    back: "malloc(size) allocates uninitialized memory containing garbage values. calloc(num, size) allocates memory and zero-initializes all bytes.",
    difficulty: 'easy',
    status: 'mastered',
    repetitions: 3
  }
];

export const storageService = {
  getProfile(): UserProfile {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.USER_PROFILE);
      if (!data) return DEFAULT_PROFILE;
      return JSON.parse(data) as UserProfile;
    } catch {
      return DEFAULT_PROFILE;
    }
  },

  saveProfile(profile: UserProfile): void {
    try {
      localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(profile));
    } catch (e) {
      console.error('Failed to save profile', e);
    }
  },

  getCourses(): Course[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.COURSES);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveCourses(courses: Course[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(courses));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save courses', e);
    }
  },

  getStudySessions(): StudySession[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.STUDY_SESSIONS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveStudySessions(sessions: StudySession[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.STUDY_SESSIONS, JSON.stringify(sessions));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save study sessions', e);
    }
  },

  addStudySession(session: StudySession): void {
    const sessions = this.getStudySessions();
    sessions.unshift(session);
    this.saveStudySessions(sessions);

    // Update profile study minutes
    const profile = this.getProfile();
    profile.stats.totalStudyMinutes += session.durationMinutes;
    this.saveProfile(profile);
  },

  getFlashcards(): Flashcard[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.FLASHCARDS);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.FLASHCARDS, '[]');
        return [];
      }
      const cards = JSON.parse(data);
      // Remove the bundled tutorial examples from existing installs; they look like generated content.
      const starterIds = new Set(['fc-1', 'fc-2', 'fc-3', 'fc-4']);
      const cleaned = Array.isArray(cards) ? cards.filter((card: Flashcard) => !starterIds.has(card.id)) : [];
      if (cleaned.length !== cards.length) localStorage.setItem(STORAGE_KEYS.FLASHCARDS, JSON.stringify(cleaned));
      return cleaned;
    } catch {
      return [];
    }
  },

  saveFlashcards(cards: Flashcard[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.FLASHCARDS, JSON.stringify(cards));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save flashcards', e);
    }
  },

  getNotes(): StudyNote[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.NOTES);
      if (!data) return [];
      const notes = JSON.parse(data) as StudyNote[];
      const realNotes = Array.isArray(notes) ? notes.filter((note) => note.id !== 'note-1') : [];
      if (realNotes.length !== notes.length) localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(realNotes));
      return realNotes;
    } catch {
      return [];
    }
  },

  saveNotes(notes: StudyNote[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save notes', e);
    }
  },

  getDocuments(): DocumentItem[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.DOCUMENTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveDocuments(docs: DocumentItem[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.DOCUMENTS, JSON.stringify(docs));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save documents', e);
    }
  },

  addDocument(doc: DocumentItem): void {
    const docs = this.getDocuments();
    docs.unshift(doc);
    this.saveDocuments(docs);
  },

  getExams(): ExamAttempt[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.EXAMS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveExams(exams: ExamAttempt[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save exams', e);
    }
  },

  addExam(attempt: ExamAttempt): void {
    const exams = this.getExams();
    exams.unshift(attempt);
    this.saveExams(exams);

    // Update profile stats
    const profile = this.getProfile();
    profile.stats.quizzesCompleted = (profile.stats.quizzesCompleted || 0) + 1;
    if (attempt.percentage > (profile.stats.bestQuizScore || 0)) {
      profile.stats.bestQuizScore = attempt.percentage;
    }
    this.saveProfile(profile);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('nexora:quiz-attempt-added'));
  },

  getRoadmap(): LearningRoadmap | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ROADMAPS);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  saveRoadmap(roadmap: LearningRoadmap): void {
    try {
      localStorage.setItem(STORAGE_KEYS.ROADMAPS, JSON.stringify(roadmap));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save roadmap', e);
    }
  },

  getConversations(): Conversation[] {
    return [];
  },

  saveConversations(convs: Conversation[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.CONVERSATIONS, JSON.stringify(convs));
    } catch (e) {
      console.error('Failed to save conversations', e);
    }
  },

  getMessages(conversationId?: string): MessageItem[] {
    void conversationId;
    return [];
  },

  clearLegacyMessagingData(): void {
    localStorage.removeItem(STORAGE_KEYS.CONVERSATIONS);
    localStorage.removeItem(STORAGE_KEYS.MESSAGES);
  },

  saveMessages(messages: MessageItem[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(messages));
    } catch (e) {
      console.error('Failed to save messages', e);
    }
  },

  // ---------- DIU Routine personalization ----------
  getRoutineSelection(userId?: string): RoutineSelection | null {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.ROUTINE_PREFS, userId));
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  saveRoutineSelection(sel: RoutineSelection | null, userId?: string): void {
    try {
      const key = userScopedKey(STORAGE_KEYS.ROUTINE_PREFS, userId);
      if (sel) localStorage.setItem(key, JSON.stringify(sel));
      else localStorage.removeItem(key);
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save routine selection', e);
    }
  },

  getPersonalExams(userId?: string): PersonalExam[] {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.PERSONAL_EXAMS, userId));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  savePersonalExams(exams: PersonalExam[], userId?: string): void {
    try {
      localStorage.setItem(userScopedKey(STORAGE_KEYS.PERSONAL_EXAMS, userId), JSON.stringify(exams));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save personal exams', e);
    }
  },

  getStudyBlocks(userId?: string): StudyBlock[] {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.STUDY_BLOCKS, userId));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveStudyBlocks(blocks: StudyBlock[], userId?: string): void {
    try {
      localStorage.setItem(userScopedKey(STORAGE_KEYS.STUDY_BLOCKS, userId), JSON.stringify(blocks));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save study blocks', e);
    }
  },

  // ---------- Question bank bookmarks & recents ----------
  getQBankBookmarks(userId?: string): any[] {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.QBANK_BOOKMARKS, userId));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveQBankBookmarks(items: any[], userId?: string): void {
    try {
      localStorage.setItem(userScopedKey(STORAGE_KEYS.QBANK_BOOKMARKS, userId), JSON.stringify(items));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save question bookmarks', e);
    }
  },

  getQBankRecents(userId?: string): any[] {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.QBANK_RECENTS, userId));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveQBankRecents(items: any[], userId?: string): void {
    try {
      localStorage.setItem(userScopedKey(STORAGE_KEYS.QBANK_RECENTS, userId), JSON.stringify(items));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save recent questions', e);
    }
  },

  // ---------- Academic profile & paper progress ----------
  getAcademicProfile(userId?: string): AcademicProfile | null {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.ACADEMIC_PROFILE, userId));
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  saveAcademicProfile(profile: AcademicProfile | null, userId?: string): void {
    try {
      const key = userScopedKey(STORAGE_KEYS.ACADEMIC_PROFILE, userId);
      if (profile) localStorage.setItem(key, JSON.stringify(profile));
      else localStorage.removeItem(key);
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save academic profile', e);
    }
  },

  getSolvedPapers(userId?: string): SolvedPaperRecord[] {
    try {
      const data = localStorage.getItem(userScopedKey(STORAGE_KEYS.QBANK_SOLVED, userId));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveSolvedPapers(records: SolvedPaperRecord[], userId?: string): void {
    try {
      localStorage.setItem(userScopedKey(STORAGE_KEYS.QBANK_SOLVED, userId), JSON.stringify(records));
      notifyDriveBackupNeeded();
    } catch (e) {
      console.error('Failed to save solved papers', e);
    }
  },

  getBackupSnapshot(userId: string): Record<string, any> {
    const roadmap = this.getRoadmap();
    const safeRoadmap = roadmap ? { ...roadmap, studentId: '' } : null;
    const documents = this.getDocuments().map((doc) => ({
      id: doc.id, name: doc.name, size: doc.size, type: doc.type,
      pageCount: doc.pageCount, uploadedAt: doc.uploadedAt
    }));
    return {
      schemaVersion: 1,
      flashcards: this.getFlashcards(),
      notes: this.getNotes(),
      courses: this.getCourses(),
      studySessions: this.getStudySessions(),
      exams: this.getExams(),
      roadmap: safeRoadmap,
      routine: this.getRoutineSelection(userId),
      personalExams: this.getPersonalExams(userId),
      studyBlocks: this.getStudyBlocks(userId),
      questionBookmarks: this.getQBankBookmarks(userId),
      questionRecents: this.getQBankRecents(userId),
      academicProfile: this.getAcademicProfile(userId),
      solvedPapers: this.getSolvedPapers(userId),
      documents
    };
  },

  restoreBackupSnapshot(snapshot: Record<string, any>, userId?: string): void {
    if (!userId || snapshot?.schemaVersion !== 1) throw new Error('This backup cannot be restored to the current account.');
    const arrayOrEmpty = (value: unknown) => Array.isArray(value) ? value : [];
    suppressDriveBackupEvents = true;
    try {
      this.saveFlashcards(arrayOrEmpty(snapshot.flashcards));
      this.saveNotes(arrayOrEmpty(snapshot.notes));
      this.saveCourses(arrayOrEmpty(snapshot.courses));
      this.saveStudySessions(arrayOrEmpty(snapshot.studySessions));
      this.saveExams(arrayOrEmpty(snapshot.exams));
      if (snapshot.roadmap && typeof snapshot.roadmap === 'object') this.saveRoadmap({ ...snapshot.roadmap, studentId: '' });
      this.saveRoutineSelection(snapshot.routine || null, userId);
      this.savePersonalExams(arrayOrEmpty(snapshot.personalExams), userId);
      this.saveStudyBlocks(arrayOrEmpty(snapshot.studyBlocks), userId);
      this.saveQBankBookmarks(arrayOrEmpty(snapshot.questionBookmarks), userId);
      this.saveQBankRecents(arrayOrEmpty(snapshot.questionRecents), userId);
      this.saveAcademicProfile(snapshot.academicProfile || null, userId);
      this.saveSolvedPapers(arrayOrEmpty(snapshot.solvedPapers), userId);
      this.saveDocuments(arrayOrEmpty(snapshot.documents).map((doc: any) => ({
        id: String(doc?.id || ''), name: String(doc?.name || ''), size: Number(doc?.size || 0),
        type: String(doc?.type || ''), pageCount: Number(doc?.pageCount || 0),
        uploadedAt: String(doc?.uploadedAt || ''), pages: [], extractedText: ''
      })).filter((doc: any) => doc.id && doc.name));
      // Original document bytes and extracted content are deliberately not included in Drive backups.
    } finally { suppressDriveBackupEvents = false; }
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nexora:account-data-restored'));
  },

  hasSeenIntro(): boolean {
    try {
      if (localStorage.getItem(STORAGE_KEYS.INTRO_SEEN) === 'true') return true;
      // Migrate the previous per-tab marker so existing users do not get replayed.
      if (sessionStorage.getItem(STORAGE_KEYS.INTRO_SEEN) === 'true') {
        localStorage.setItem(STORAGE_KEYS.INTRO_SEEN, 'true');
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  setSeenIntro(): void {
    try {
      localStorage.setItem(STORAGE_KEYS.INTRO_SEEN, 'true');
    } catch (e) {
      console.error('Failed to set intro state', e);
    }
  }
};
