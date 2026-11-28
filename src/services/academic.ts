import {
  AcademicProfile, AcademicCourseSelection, SolvedPaperRecord, CoursePaperProgress,
  QBankQuestionDetail, QBankQuestionPage, SemesterPaperProgress
} from '../types';
import { storageService } from './storage';
import { qbankService } from './qbank';
import { learningIntelligence } from './learningIntelligence';
import { supabase } from './supabase';

// Reuse the existing owner-protected ledger created by the student intelligence migration.
const COMPLETION_TABLE = 'student_qbank_progress';
const PROFILE_TABLE = 'student_academic_profiles';
const PROGRESS_EVENT = 'nexora:academic-progress-changed';
const mapCache = new Map<string, { data: SemesterPaperProgress; ts: number }>();
const MAP_TTL = 5 * 60 * 1000;

function isSignedInId(userId?: string): userId is string {
  return Boolean(userId && userId !== 'guest');
}

function isMissingAcademicTable(error: any): boolean {
  return error?.code === 'PGRST205' || error?.code === '42P01' || /could not find the table .* in the schema cache/i.test(error?.message || '');
}

function isMissingAcademicColumn(error: any): boolean {
  return error?.code === 'PGRST204' || error?.code === '42703' || /could not find the .* column/i.test(error?.message || '');
}

function paperKey(questionId: number): string {
  return `diuqbank:question:${questionId}`;
}

function normalizeExamType(name: string): 'midterm' | 'final' | null {
  const normalized = name.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (normalized === 'midterm' || normalized === 'mid') return 'midterm';
  if (normalized === 'final' || normalized === 'finalexam') return 'final';
  return null;
}

function percent(solved: number, eligible: number): number | null {
  return eligible ? Math.round((solved / eligible) * 1000) / 10 : null;
}

function countProgress(solved: number, eligible: number) {
  return { solved, eligible, percent: percent(solved, eligible) };
}

function emitProgressChanged(userId?: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROGRESS_EVENT, { detail: { userId } }));
  }
}

function toLocalRecord(row: any): SolvedPaperRecord {
  return {
    questionId: Number(row.question_paper_id ?? row.question_id ?? row.questionId),
    paperKey: String(row.paper_key ?? row.paperKey ?? paperKey(Number(row.question_paper_id ?? row.question_id ?? row.questionId))),
    courseId: Number(row.course_id ?? row.courseId ?? 0),
    departmentId: Number(row.department_id ?? row.departmentId ?? 0),
    courseName: String(row.course_name ?? row.courseName ?? 'Unknown course'),
    departmentName: String(row.department_name ?? row.departmentName ?? ''),
    semesterId: Number(row.semester_id ?? row.semesterId ?? 0),
    semesterName: String(row.semester_name ?? row.semesterName ?? ''),
    examTypeId: Number(row.exam_type_id ?? row.examTypeId ?? 0),
    examTypeName: String(row.exam_type_name ?? row.examTypeName ?? ''),
    solved: Boolean(row.solved ?? row.is_solved),
    solvedAt: (row.solved_at ?? row.solvedAt) || undefined,
    updatedAt: String(row.updated_at ?? row.updatedAt ?? new Date().toISOString())
  };
}

function toCloudRow(userId: string, record: SolvedPaperRecord) {
  return {
    user_id: userId,
    question_paper_id: record.questionId,
    department_id: record.departmentId || null,
    course_id: record.courseId,
    course_name: record.courseName,
    department_name: record.departmentName,
    semester_id: record.semesterId || null,
    semester_name: record.semesterName,
    exam_type_id: record.examTypeId || null,
    exam_type_name: record.examTypeName,
    solved: record.solved,
    solved_at: record.solved ? record.solvedAt || new Date().toISOString() : null,
    updated_at: record.updatedAt
  };
}

function toCoreCloudRow(userId: string, record: SolvedPaperRecord) {
  const row = toCloudRow(userId, record);
  return {
    user_id: row.user_id,
    question_paper_id: row.question_paper_id,
    course_id: row.course_id,
    semester_id: row.semester_id,
    exam_type_id: row.exam_type_id,
    solved: row.solved,
    solved_at: row.solved_at,
    updated_at: row.updated_at
  };
}

function mergeSolvedRecords(localRecords: SolvedPaperRecord[], cloudRecords: SolvedPaperRecord[]): SolvedPaperRecord[] {
  const recordsByQuestion = new Map<number, { record: SolvedPaperRecord; source: 'local' | 'cloud' }>();
  for (const [source, records] of [['local', localRecords], ['cloud', cloudRecords]] as const) {
    for (const record of records) {
      const current = recordsByQuestion.get(record.questionId);
      const currentTime = Date.parse(current?.record.updatedAt || '');
      const recordTime = Date.parse(record.updatedAt || '');
      // Preserve a newer local toggle while an earlier cloud read is in flight.
      // Keep local metadata if a fallback core-schema cloud row has the same timestamp.
      if (!current || recordTime > currentTime || (recordTime === currentTime && source === 'local')) {
        recordsByQuestion.set(record.questionId, { record, source });
      }
    }
  }
  return [...recordsByQuestion.values()].map(({ record }) => record);
}

/** Pure deterministic aggregation: one unique QBank question record is one paper slot. */
export function calculateSemesterProgress(
  profile: AcademicProfile,
  items: QBankQuestionPage['items'],
  records: SolvedPaperRecord[]
): SemesterPaperProgress {
  const solvedById = new Map(records.map((record) => [record.questionId, record]));
  const paperById = new Map<number, any>();
  for (const item of items) {
    const type = normalizeExamType(item.examType?.name || '');
    const examTypeName = type === 'midterm' ? 'Midterm' : type === 'final' ? 'Final' : String(item.examType?.name || '').trim();
    if (!examTypeName || item.department?.id !== profile.departmentId || item.semester?.id !== profile.qbankSemesterId) continue;
    paperById.set(item.id, {
      questionId: item.id,
      paperKey: paperKey(item.id),
      courseId: item.course.id,
      courseName: item.course.name,
      semesterId: item.semester.id,
      semesterName: item.semester.name,
      examTypeId: item.examType.id,
      examTypeName,
      submissionCount: item.submissionCounts?.published || 0,
      solved: Boolean(solvedById.get(item.id)?.solved),
      solvedAt: solvedById.get(item.id)?.solvedAt
    });
  }
  const courseMap = new Map<number, any>();
  for (const paper of paperById.values()) {
    if (!courseMap.has(paper.courseId)) courseMap.set(paper.courseId, { courseId: paper.courseId, courseName: paper.courseName, papers: [] });
    courseMap.get(paper.courseId).papers.push(paper);
  }
  const courses = [...courseMap.values()].sort((a, b) => a.courseName.localeCompare(b.courseName)).map((course) => {
    const papers = course.papers.sort((a: any, b: any) => a.examTypeName.localeCompare(b.examTypeName) || a.questionId - b.questionId);
    const solved = papers.filter((paper: any) => paper.solved).length;
    const mid = papers.filter((paper: any) => normalizeExamType(paper.examTypeName) === 'midterm');
    const fin = papers.filter((paper: any) => normalizeExamType(paper.examTypeName) === 'final');
    return {
      ...course, papers, solved, eligible: papers.length, remaining: papers.length - solved,
      percent: percent(solved, papers.length),
      midterm: countProgress(mid.filter((paper: any) => paper.solved).length, mid.length),
      final: countProgress(fin.filter((paper: any) => paper.solved).length, fin.length)
    };
  });
  const papers = [...paperById.values()];
  const solved = papers.filter((paper) => paper.solved).length;
  const mid = papers.filter((paper) => normalizeExamType(paper.examTypeName) === 'midterm');
  const fin = papers.filter((paper) => normalizeExamType(paper.examTypeName) === 'final');
  return {
    departmentId: profile.departmentId!,
    departmentName: profile.departmentName,
    qbankSemesterId: profile.qbankSemesterId!,
    qbankSemesterName: profile.qbankSemesterName || papers[0]?.semesterName || '',
    courses,
    solved,
    eligible: papers.length,
    remaining: papers.length - solved,
    percent: percent(solved, papers.length),
    midterm: countProgress(mid.filter((paper) => paper.solved).length, mid.length),
    final: countProgress(fin.filter((paper) => paper.solved).length, fin.length),
    complete: papers.length > 0 && solved === papers.length,
    unresolvedCourseIds: []
  };
}

export const academicService = {
  getProfile(userId?: string): AcademicProfile | null {
    return storageService.getAcademicProfile(userId);
  },

  async loadProfile(userId?: string): Promise<AcademicProfile | null> {
    if (!isSignedInId(userId) || !supabase) return this.getProfile(userId);
    const { data: session } = await supabase.auth.getSession();
    if (session.session?.user.id !== userId) throw new Error('Sign in again to load this academic profile.');
    const { data, error } = await supabase.from(PROFILE_TABLE).select('*').eq('user_id', userId).maybeSingle();
    if (error && isMissingAcademicTable(error)) return this.getProfile(userId);
    if (error) throw error;
    if (!data) return this.getProfile(userId);
    const profile: AcademicProfile = {
      departmentId: data.department_id ?? null,
      departmentName: data.department_name || '',
      courses: Array.isArray(data.selected_courses) ? data.selected_courses : [],
      batch: data.batch || '',
      section: data.section || '',
      academicSemester: data.academic_semester || '',
      curriculumSemester: data.academic_semester || '',
      academicSession: data.academic_session || '',
      qbankSemesterId: data.qbank_semester_id ?? null,
      qbankSemesterName: data.qbank_semester_name || '',
      updatedAt: data.updated_at || new Date().toISOString()
    };
    storageService.saveAcademicProfile(profile, userId);
    emitProgressChanged(userId);
    return profile;
  },

  async saveProfileToCloud(profile: AcademicProfile, userId: string): Promise<void> {
    if (!supabase || !isSignedInId(userId)) return;
    const { data: session } = await supabase.auth.getSession();
    if (session.session?.user.id !== userId) throw new Error('Sign in again before saving this academic profile.');
    const { error } = await supabase.from(PROFILE_TABLE).upsert({
      user_id: userId,
      department_id: profile.departmentId,
      department_name: profile.departmentName,
      batch: profile.batch || null,
      section: profile.section || null,
      academic_semester: profile.academicSemester || profile.curriculumSemester || null,
      academic_session: profile.academicSession || null,
      qbank_semester_id: profile.qbankSemesterId || null,
      qbank_semester_name: profile.qbankSemesterName || null,
      selected_courses: profile.courses || [],
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error && !isMissingAcademicTable(error)) throw error;
  },

  saveProfile(profile: AcademicProfile | null, userId?: string): void {
    storageService.saveAcademicProfile(profile, userId);
    mapCache.clear();
    emitProgressChanged(userId);
    if (!profile || !isSignedInId(userId) || !supabase) return;
    void supabase.from(PROFILE_TABLE).upsert({
      user_id: userId,
      department_id: profile.departmentId,
      department_name: profile.departmentName,
      batch: profile.batch || null,
      section: profile.section || null,
      academic_semester: profile.academicSemester || profile.curriculumSemester || null,
      academic_session: profile.academicSession || null,
      qbank_semester_id: profile.qbankSemesterId || null,
      qbank_semester_name: profile.qbankSemesterName || null,
      selected_courses: profile.courses || [],
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' }).then(({ error }) => {
      if (error) console.error('[NEXORA] Academic profile save failed:', error.message);
    });
  },

  getSolvedRecords(userId?: string): SolvedPaperRecord[] {
    return storageService.getSolvedPapers(userId);
  },

  async loadSolvedRecords(userId?: string): Promise<SolvedPaperRecord[]> {
    if (!isSignedInId(userId) || !supabase) return this.getSolvedRecords(userId);
    const { data, error } = await supabase.from(COMPLETION_TABLE).select('*').eq('user_id', userId);
    if (error && isMissingAcademicTable(error)) return this.getSolvedRecords(userId);
    if (error) throw error;
    const records = mergeSolvedRecords(this.getSolvedRecords(userId), (data || []).map(toLocalRecord));
    storageService.saveSolvedPapers(records, userId);
    return records;
  },

  subscribeToProgress(userId: string | undefined, onChange: () => void): () => void {
    if (!isSignedInId(userId) || !supabase) return () => {};
    const channel = supabase.channel(`qbank-progress-${userId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: COMPLETION_TABLE, filter: `user_id=eq.${userId}`
      }, () => {
        mapCache.clear();
        emitProgressChanged(userId);
        onChange();
      })
      .subscribe();
    return () => { void supabase!.removeChannel(channel); };
  },

  isSolved(questionId: number, userId?: string): boolean {
    return this.getSolvedRecords(userId).some((record) => record.questionId === questionId && record.solved);
  },

  async setSolved(
    question: QBankQuestionDetail | QBankQuestionPage['items'][number],
    solved: boolean,
    userId?: string
  ): Promise<SolvedPaperRecord[]> {
    const q = question as any;
    const current = this.getSolvedRecords(userId);
    const index = current.findIndex((record) => record.questionId === q.id);
    const now = new Date().toISOString();
    const record: SolvedPaperRecord = {
      questionId: q.id,
      paperKey: paperKey(q.id),
      courseId: q.course?.id ?? 0,
      departmentId: q.department?.id ?? 0,
      courseName: q.course?.name || 'Unknown course',
      departmentName: q.department?.name || '',
      semesterId: q.semester?.id ?? 0,
      semesterName: q.semester?.name || '',
      examTypeId: q.examType?.id ?? 0,
      examTypeName: q.examType?.name || '',
      solved,
      solvedAt: solved ? (index >= 0 && current[index].solvedAt) || now : undefined,
      updatedAt: now
    };

    if (isSignedInId(userId) && supabase) {
      const { data: session } = await supabase.auth.getSession();
      if (session.session?.user.id !== userId) throw new Error('Sign in again to save Question Bank progress to this account.');
      let { error } = await supabase.from(COMPLETION_TABLE).upsert(toCloudRow(userId, record), { onConflict: 'user_id,question_paper_id' });
      if (error && isMissingAcademicColumn(error)) {
        ({ error } = await supabase.from(COMPLETION_TABLE).upsert(toCoreCloudRow(userId, record), { onConflict: 'user_id,question_paper_id' }));
      }
      if (error && !isMissingAcademicTable(error)) throw error;
    }

    const next = [...current];
    if (index >= 0) next[index] = record;
    else next.push(record);
    storageService.saveSolvedPapers(next, userId);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nexora:academic-profile-changed', { detail: { userId } }));
    mapCache.clear();
    emitProgressChanged(userId);
    try {
      learningIntelligence.recordEvent({
        studentId: userId || storageService.getProfile().id,
        eventType: 'paper_solved', courseId: record.courseId, module: 'qbank',
        relatedResourceId: String(record.questionId),
        metadata: { semesterId: record.semesterId, examTypeId: record.examTypeId, solved }
      });
    } catch (error) {
      // A secondary NALI event must not undo or hide a saved QBank completion.
      console.warn('[NEXORA] Saved QBank completion; NALI event sync was deferred:', error);
    }
    return next;
  },

  async buildStudentSemesterMap(profile: AcademicProfile | null, userId?: string, force = false): Promise<SemesterPaperProgress | null> {
    if (!profile?.departmentId || !profile.qbankSemesterId) return null;
    const key = `${profile.departmentId}:${profile.qbankSemesterId}:${userId || 'guest'}`;
    const hit = mapCache.get(key);
    if (!force && hit && Date.now() - hit.ts < MAP_TTL) return hit.data;

    const [items, records] = await Promise.all([
      qbankService.getAllQuestions({ departmentId: profile.departmentId, semesterId: profile.qbankSemesterId }),
      this.loadSolvedRecords(userId)
    ]);
    const result = calculateSemesterProgress(profile, items, records);
    mapCache.set(key, { data: result, ts: Date.now() });
    return result;
  },

  // Compatibility helpers used by other existing NEXORA surfaces.
  async getAvailableForCourse(courseId: number, filters: { semesterId?: number; examTypeId?: number } = {}): Promise<number> {
    return (await qbankService.getQuestions({ courseId, ...filters, pageSize: 1 })).total;
  },
  async courseProgress(course: AcademicCourseSelection, userId?: string): Promise<CoursePaperProgress> {
    const available = await this.getAvailableForCourse(course.courseId);
    const solved = this.getSolvedRecords(userId).filter((record) => record.courseId === course.courseId && record.solved).length;
    return { courseId: course.courseId, courseName: course.name, available, solved: Math.min(solved, available || solved), remaining: Math.max(0, available - solved), percent: available ? Math.round((solved / available) * 1000) / 10 : -1 };
  },
  async overallProgress(profile: AcademicProfile | null, userId?: string) {
    const map = await this.buildStudentSemesterMap(profile, userId);
    return map ? { solved: map.solved, available: map.eligible, percent: map.percent } : { solved: 0, available: 0, percent: null };
  },
  async filteredProgress(courseId: number, userId: string | undefined, filters: { semesterId?: number; examTypeId?: number }) {
    const available = await this.getAvailableForCourse(courseId, filters);
    const solved = this.getSolvedRecords(userId).filter((record) => record.courseId === courseId && record.solved && (!filters.semesterId || record.semesterId === filters.semesterId) && (!filters.examTypeId || record.examTypeId === filters.examTypeId)).length;
    return { available, solved: Math.min(solved, available || solved), percent: percent(solved, available) };
  }
};
