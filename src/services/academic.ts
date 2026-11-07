import { AcademicProfile, AcademicCourseSelection, SolvedPaperRecord, CoursePaperProgress, QBankQuestionDetail, QBankQuestionPage } from '../types';
import { storageService } from './storage';
import { qbankService } from './qbank';
import { learningIntelligence } from './learningIntelligence';

/**
 * Personal academic tracker: real DIUQBank catalogue selections and
 * explicit per-paper "solved" marks. All progress derives from actual
 * upstream records — nothing is fabricated.
 */

// Cache of available-paper totals per course (questions endpoint returns `total`)
const availableCache = new Map<number, { total: number; ts: number }>();
const AVAILABLE_TTL = 10 * 60 * 1000;

export const academicService = {
  getProfile(userId?: string): AcademicProfile | null {
    return storageService.getAcademicProfile(userId);
  },

  saveProfile(profile: AcademicProfile | null, userId?: string): void {
    storageService.saveAcademicProfile(profile, userId);
  },

  // ---------- Solved paper records ----------
  getSolvedRecords(userId?: string): SolvedPaperRecord[] {
    return storageService.getSolvedPapers(userId);
  },

  isSolved(questionId: number, userId?: string): boolean {
    return this.getSolvedRecords(userId).some((r) => r.questionId === questionId && r.solved);
  },

  /** Explicit student action only — opening/viewing never calls this. */
  setSolved(question: QBankQuestionDetail | QBankQuestionPage['items'][number], solved: boolean, userId?: string): SolvedPaperRecord[] {
    const q = question as any;
    const records = this.getSolvedRecords(userId);
    const idx = records.findIndex((r) => r.questionId === q.id);
    const now = new Date().toISOString();
    const record: SolvedPaperRecord = {
      questionId: q.id,
      courseId: q.course?.id ?? 0,
      courseName: q.course?.name || 'Unknown course',
      departmentName: q.department?.name || '',
      semesterId: q.semester?.id ?? 0,
      semesterName: q.semester?.name || '',
      examTypeId: q.examType?.id ?? 0,
      examTypeName: q.examType?.name || '',
      solved,
      solvedAt: solved ? (idx >= 0 && records[idx].solvedAt) || now : undefined,
      updatedAt: now
    };
    if (idx >= 0) records[idx] = record;
    else records.push(record);
    // unique per (user, questionId) guaranteed by findIndex on questionId
    storageService.saveSolvedPapers(records, userId);
    learningIntelligence.recordEvent({
      studentId: userId || storageService.getProfile().id,
      eventType: 'paper_solved', courseId: record.courseId, module: 'qbank',
      relatedResourceId: String(record.questionId),
      metadata: { semesterId: record.semesterId, examTypeId: record.examTypeId, solved }
    });
    learningIntelligence.syncQbankProgress({
      questionPaperId: record.questionId, courseId: record.courseId,
      semesterId: record.semesterId, examTypeId: record.examTypeId,
      solved: record.solved, solvedAt: record.solvedAt
    });
    return records;
  },

  // ---------- Real available-paper counts ----------
  async getAvailableForCourse(courseId: number, filters: { semesterId?: number; examTypeId?: number } = {}): Promise<number> {
    const key = `${courseId}:${filters.semesterId ?? ''}:${filters.examTypeId ?? ''}`;
    const hit = availableCache.get(courseId);
    if (!filters.semesterId && !filters.examTypeId && hit && Date.now() - hit.ts < AVAILABLE_TTL) {
      return hit.total;
    }
    const page = await qbankService.getQuestions({
      courseId,
      semesterId: filters.semesterId,
      examTypeId: filters.examTypeId,
      pageSize: 1
    });
    if (!filters.semesterId && !filters.examTypeId) {
      availableCache.set(courseId, { total: page.total, ts: Date.now() });
    }
    void key;
    return page.total;
  },

  // ---------- Progress calculations ----------
  /** Solved/available/percent for one course. percent = -1 when no papers exist. */
  async courseProgress(course: AcademicCourseSelection, userId?: string): Promise<CoursePaperProgress> {
    const available = await this.getAvailableForCourse(course.courseId);
    const solved = this.getSolvedRecords(userId).filter(
      (r) => r.courseId === course.courseId && r.solved
    ).length;
    return {
      courseId: course.courseId,
      courseName: course.name,
      available,
      solved: Math.min(solved, available || solved),
      remaining: Math.max(0, available - solved),
      percent: available > 0 ? Math.round((solved / available) * 1000) / 10 : -1
    };
  },

  /** Weighted overall: total solved / total available across selected courses. */
  async overallProgress(profile: AcademicProfile | null, userId?: string): Promise<{ solved: number; available: number; percent: number | null }> {
    if (!profile || profile.courses.length === 0) return { solved: 0, available: 0, percent: null };
    const records = this.getSolvedRecords(userId);
    let totalAvailable = 0;
    let totalSolved = 0;
    for (const c of profile.courses) {
      const avail = await this.getAvailableForCourse(c.courseId);
      totalAvailable += avail;
      totalSolved += records.filter((r) => r.courseId === c.courseId && r.solved).length;
    }
    totalSolved = Math.min(totalSolved, totalAvailable);
    return {
      solved: totalSolved,
      available: totalAvailable,
      percent: totalAvailable > 0 ? Math.round((totalSolved / totalAvailable) * 1000) / 10 : null
    };
  },

  /** Filtered progress within a course (exam session and/or exam type). */
  async filteredProgress(
    courseId: number,
    userId: string | undefined,
    filters: { semesterId?: number; examTypeId?: number }
  ): Promise<{ available: number; solved: number; percent: number | null }> {
    const available = await this.getAvailableForCourse(courseId, filters);
    const solved = this.getSolvedRecords(userId).filter(
      (r) =>
        r.courseId === courseId &&
        r.solved &&
        (!filters.semesterId || r.semesterId === filters.semesterId) &&
        (!filters.examTypeId || r.examTypeId === filters.examTypeId)
    ).length;
    return {
      available,
      solved: Math.min(solved, available || solved),
      percent: available > 0 ? Math.round((solved / available) * 1000) / 10 : null
    };
  }
};
