export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  studentId: string;
  department: string;
  university: string;
  batch: string;
  bio: string;
  avatarUrl: string;
  theme: 'dark' | 'light';
  createdAt: string;
  stats: {
    totalStudyMinutes: number;
    studyStreakDays: number;
    completedTopics: number;
    quizzesCompleted: number;
    bestQuizScore: number;
    chessRating: number;
    chessWins: number;
    typingBestWpm: number;
    memoryBestMoves: number;
    cardsMastered?: number;
    documentsParsed?: number;
  };
}

export interface CourseTopic {
  id: string;
  title: string;
  completed: boolean;
  notes?: string;
  lastReviewed?: string;
}

export interface CourseChapter {
  id: string;
  title: string;
  topics: CourseTopic[];
}

export interface Course {
  id: string;
  code: string;
  title: string;
  credits: number;
  semester: string;
  category: 'Core' | 'Major Elective' | 'Mathematics' | 'Basic Science' | 'General';
  description: string;
  chapters: CourseChapter[];
  isEnrolled: boolean;
}

export interface StudySession {
  id: string;
  courseId?: string;
  courseCode?: string;
  courseTitle?: string;
  durationMinutes: number;
  type: 'pomodoro' | 'countdown' | 'stopwatch';
  timestamp: string;
  notes?: string;
}

export interface Flashcard {
  id: string;
  subject: string;
  topic: string;
  front: string;
  back: string;
  difficulty: 'easy' | 'medium' | 'hard';
  status: 'new' | 'learning' | 'mastered';
  repetitions: number;
  intervalDays?: number; // SM-2 interval
  easinessFactor?: number; // SM-2 EF, default 2.5
  lastReviewed?: string;
  nextReviewDate?: string;
  sourceDocumentId?: string;
  deckName?: string;
  sourceReferences?: string[];
}

export interface MCQQuestion {
  id: string;
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  subject: string;
  topic?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  type?: 'single' | 'multiple' | 'true-false' | 'short';
  sourceReferences?: string[];
}

export interface ExamAttempt {
  id: string;
  examTitle: string;
  subject: string;
  topic?: string;
  totalQuestions: number;
  score: number;
  percentage: number;
  timeSpentSeconds: number;
  weakTopics: string[];
  strongTopics: string[];
  questions: Array<{
    question: string;
    options: string[];
    userAnswerIndex: number;
    correctOptionIndex: number;
    isCorrect: boolean;
    explanation: string;
    topic?: string;
    sourceReferences?: string[];
  }>;
  completedAt: string;
}

export interface StudyNote {
  id: string;
  title: string;
  subject: string;
  topic: string;
  format: 'beginner' | 'detailed' | 'exam' | 'formula' | 'revision' | 'bullet' | 'definitions' | 'tables';
  content: string;
  createdAt: string;
  updatedAt: string;
  sourceDocumentId?: string;
  tags?: string[];
}

export interface DocumentPage {
  pageNumber: number;
  /** Real page/slide location when available; use a section label for text-only extraction. */
  citationLabel?: string;
  title?: string;
  text: string;
  tables?: Array<{ headers: string[]; rows: string[][] }> | string[];
  formulas?: string[];
  paragraphs?: string[];
  bullets?: string[];
  headingLevel?: number;
  hyperlinks?: string[];
  hasImages?: boolean;
  isLikelyScanned?: boolean;
  needsVisualReview?: boolean;
  visualSummary?: string;
  extractionConfidence?: number;
  extractionStatus?: 'complete' | 'partial' | 'failed';
  normalizedText?: string;
  extractionQuality?: { score: number; textCoverage: number; characterValidity: number; lineDiversity: number; visualConfidence: number; watermarkPenalty: number; warnings: string[] };
}

export interface DocumentItem {
  id: string;
  studentId?: string;
  name: string;
  size: number;
  type: string; // 'pdf' | 'pptx' | 'docx' | 'image'
  mimeType?: string;
  pageCount: number;
  pages: DocumentPage[];
  extractedText: string;
  summary?: string;
  uploadedAt: string;
  parsedStructure?: {
    headings: string[];
    slideCount?: number;
    tableCount?: number;
    formulaCount?: number;
    extractionStatus?: 'complete' | 'partial' | 'failed';
    extractionNote?: string;
    extractedCharCount?: number;
    extractionVersion?: number;
    report?: Record<string, any>;
    cloudIndexed?: boolean;
  };
}

export interface LearningRoadmap {
  id: string;
  studentId: string;
  title: string;
  subject: string;
  currentLevel: string;
  weeklyGoalHours: number;
  dailyPlan: Array<{
    day: string;
    tasks: string[];
    estimatedMinutes: number;
    completed: boolean;
  }>;
  milestones: Array<{
    id: string;
    title: string;
    status: 'pending' | 'in-progress' | 'completed';
    topics: string[];
  }>;
  weakAreasTargeted: string[];
  generatedAt: string;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  content: string;
  timestamp: string;
  isRead: boolean;
}

export interface Conversation {
  id: string;
  participantId: string;
  participantName: string;
  participantAvatar?: string;
  participantAvatars?: string[];
  participantStudentId?: string;
  lastMessage: string;
  lastTimestamp: string;
  unreadCount: number;
  isOnline: boolean;
}

export interface GameRoom {
  id: string;
  code: string;
  gameType: 'chess' | 'quiz';
  hostId: string;
  hostName: string;
  guestId?: string;
  guestName?: string;
  status: 'waiting' | 'active' | 'completed';
  gameState?: any;
  createdAt: string;
}

// ==================== DIU QUESTION BANK (DIUQBank / diuqbank.com) ====================

export interface QBankDepartment {
  id: number;
  name: string;
  shortName: string;
  publishedCount?: number;
}

export interface QBankCourse {
  id: number;
  name: string;
  departmentId: number;
  publishedCount?: number;
  code?: string | null;
  aliases?: string[];
}

export interface QBankSemester {
  id: number;
  name: string;
}

export interface QBankExamType {
  id: number;
  name: string;
}

export interface QBankTaxonomy {
  departments: QBankDepartment[];
  courses: QBankCourse[];
  semesters: QBankSemester[];
  examTypes: QBankExamType[];
}

export interface QBankQuestionListItem {
  id: number;
  department: { id: number; name: string; shortName: string };
  course: { id: number; name: string };
  semester: { id: number; name: string };
  examType: { id: number; name: string };
  viewCount: number;
  viewsToday?: number | null;
  submissionCounts: { published: number; pendingReview: number; rejected: number };
}

export interface QBankQuestionPage {
  items: QBankQuestionListItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface QBankSubmission {
  id: number;
  status: string;
  fileSize?: number | null;
  createdAt: string;
  section?: string | null;
  batch?: string | null;
  likeCount?: number;
  dislikeCount?: number;
  viewCount?: number;
  uploader?: { id?: string; username?: string; name?: string; image?: string | null } | null;
  fileUrl?: string | null;
  /** Extracted plain text of the paper, when the upstream API provides it. */
  text?: string | null;
}

export interface QBankQuestionDetail extends QBankQuestionListItem {
  submissions: QBankSubmission[];
  viewToken?: string;
}

export interface QBankBookmark {
  id: number;
  courseName: string;
  departmentName: string;
  semesterName: string;
  examTypeName: string;
  savedAt: string;
}

export interface QBankRecentItem extends QBankBookmark {
  viewedAt: string;
}

// ==================== DIU CLASS ROUTINE (diu-routine / routine.diuhub.bd) ====================

export interface RoutineDepartment {
  id: string;
  name: string;
  code: string;
  routineVersion?: string | null;
  updatedAt?: string;
}

export interface RoutineSectionIndex {
  tag: string; // e.g. "CSE_41_A"
  deptCode: string;
  deptName: string;
  batch: string;
  batchYear: number | null;
  semester: number | null;
  section: string;
  entryCount: number;
}

export interface RoutineEntry {
  w: number | null; // weekday_index 0=Sunday..6=Saturday
  wd: string | null; // weekday name
  s: number | null; // start minute of day
  e: number | null; // end minute of day
  c: string; // course code
  t: string; // course title
  f: string | null; // faculty name
  ti: string | null; // faculty initials
  r: string | null; // room
  b: string | null; // building
}

export interface RoutineSelection {
  deptCode: string;
  tag: string;
  label: string; // e.g. "CSE · 41st Batch · Section A"
}

export interface PersonalExam {
  id: string;
  title: string;
  courseCode?: string;
  courseName?: string;
  date: string; // ISO date YYYY-MM-DD
  startTime?: string; // "HH:MM" 24h
  endTime?: string;
  room?: string;
  notes?: string;
  createdAt: string;
}

export interface StudyBlock {
  id: string;
  label: string;
  dayOfWeek: number; // 0=Sunday..6=Saturday
  startMin: number;
  endMin: number;
  createdAt: string;
}

// ==================== PERSONAL ACADEMIC PROFILE & PAPER PROGRESS ====================

export interface AcademicCourseSelection {
  courseId: number;          // real DIUQBank course id
  name: string;              // real course title from the catalogue
  departmentId: number;
  curriculumSemester?: string; // student's own curriculum semester (NOT a DIUQBank exam session)
  addedAt: string;
  completed?: boolean;
}

export interface AcademicProfile {
  departmentId: number | null;
  departmentName: string;
  courses: AcademicCourseSelection[];
  curriculumSemester?: string;
  /** User's own current DIU term (independent of a historical QBank session). */
  academicSemester?: string;
  batch?: string;
  section?: string;
  academicSession?: string;
  /** Historical session selected directly from DIUQBank's semester catalogue. */
  qbankSemesterId?: number | null;
  qbankSemesterName?: string;
  updatedAt: string;
}

export interface SolvedPaperRecord {
  questionId: number;        // DIUQBank question (= one exam paper slot)
  paperKey?: string;
  courseId: number;
  departmentId?: number;
  courseName: string;
  departmentName: string;
  semesterId: number;
  semesterName: string;      // DIUQBank exam session, e.g. "Spring 26"
  examTypeId: number;
  examTypeName: string;
  solved: boolean;
  solvedAt?: string;
  updatedAt: string;
}

export interface CoursePaperProgress {
  courseId: number;
  courseName: string;
  available: number;   // real total from DIUQBank
  solved: number;
  remaining: number;
  percent: number;     // 0-100, or -1 when no papers exist
}

export interface SemesterPaperProgress {
  departmentId: number;
  departmentName: string;
  qbankSemesterId: number;
  qbankSemesterName: string;
  courses: Array<{
    courseId: number;
    courseName: string;
    papers: Array<{
      questionId: number;
      paperKey: string;
      semesterId: number;
      semesterName: string;
      examTypeId: number;
      examTypeName: string;
      submissionCount: number;
      solved: boolean;
      solvedAt?: string;
    }>;
    solved: number;
    eligible: number;
    remaining: number;
    percent: number | null;
    midterm: { solved: number; eligible: number; percent: number | null };
    final: { solved: number; eligible: number; percent: number | null };
  }>;
  solved: number;
  eligible: number;
  remaining: number;
  percent: number | null;
  midterm: { solved: number; eligible: number; percent: number | null };
  final: { solved: number; eligible: number; percent: number | null };
  complete: boolean;
  unresolvedCourseIds: number[];
}
