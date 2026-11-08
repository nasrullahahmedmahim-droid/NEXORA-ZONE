import {
  QBankTaxonomy,
  QBankQuestionPage,
  QBankQuestionDetail,
  QBankBookmark,
  QBankRecentItem
} from '../types';
import { storageService } from './storage';

/**
 * DIU Question Bank client.
 * Data is proxied through the NEXORA Express server (/api/qbank/*),
 * which fronts the public DIUQBank API (https://diuqbank.com, project:
 * github.com/SourovCodes/DIUQBank). Responses are cached briefly
 * server-side; taxonomy is also cached in memory here.
 */

const QBANK_SOURCE = {
  name: 'DIUQBank',
  url: 'https://diuqbank.com',
  repo: 'https://github.com/SourovCodes/DIUQBank'
};

export { QBANK_SOURCE };

export interface QBankFilters {
  departmentId?: number;
  courseId?: number;
  semesterId?: number;
  examTypeId?: number;
  sort?: 'newest' | 'popular' | 'az';
  page?: number;
  pageSize?: number;
}

export type QBankQuestion = QBankQuestionPage['items'][number];

let taxonomyCache: { data: QBankTaxonomy; ts: number } | null = null;
const TAXONOMY_TTL = 10 * 60 * 1000;
const detailCache = new Map<number, { data: QBankQuestionDetail; ts: number }>();
const DETAIL_TTL = 5 * 60 * 1000;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (res.status === 403 || (res.status >= 500 && /\b403\b/.test(body?.error || ''))) {
      throw new Error('DIUQBank is refusing requests from NEXORA’s server (HTTP 403). Open DIUQBank directly while service access is unavailable.');
    }
    throw new Error(body?.error || `Question bank request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const qbankService = {
  source: QBANK_SOURCE,

  async getTaxonomy(): Promise<QBankTaxonomy> {
    if (taxonomyCache && Date.now() - taxonomyCache.ts < TAXONOMY_TTL) {
      return taxonomyCache.data;
    }
    const data = await getJson<QBankTaxonomy>('/api/qbank/taxonomy');
    taxonomyCache = { data, ts: Date.now() };
    return data;
  },

  async getQuestions(filters: QBankFilters = {}): Promise<QBankQuestionPage> {
    const params = new URLSearchParams();
    if (filters.departmentId) params.set('departmentId', String(filters.departmentId));
    if (filters.courseId) params.set('courseId', String(filters.courseId));
    if (filters.semesterId) params.set('semesterId', String(filters.semesterId));
    if (filters.examTypeId) params.set('examTypeId', String(filters.examTypeId));
    if (filters.sort) params.set('sort', filters.sort);
    params.set('page', String(filters.page ?? 1));
    params.set('pageSize', String(filters.pageSize ?? 20));
    return getJson<QBankQuestionPage>(`/api/qbank/questions?${params.toString()}`);
  },

  /** Fetch every matching real catalog record, following the upstream total. */
  async getAllQuestions(filters: Omit<QBankFilters, 'page' | 'pageSize'> = {}): Promise<QBankQuestion[]> {
    const pageSize = 100;
    const first = await this.getQuestions({ ...filters, page: 1, pageSize });
    const items = [...first.items];
    const pageCount = Math.ceil(first.total / Math.max(1, first.pageSize || pageSize));
    for (let page = 2; page <= pageCount; page += 1) {
      const result = await this.getQuestions({ ...filters, page, pageSize });
      items.push(...result.items);
    }
    const unique = new Map<number, QBankQuestion>();
    for (const item of items) unique.set(item.id, item);
    return [...unique.values()];
  },

  async getQuestion(id: number): Promise<QBankQuestionDetail> {
    const hit = detailCache.get(id);
    if (hit && Date.now() - hit.ts < DETAIL_TTL) return hit.data;
    const data = await getJson<QBankQuestionDetail>(`/api/qbank/questions/${id}`);
    detailCache.set(id, { data, ts: Date.now() });
    return data;
  },

  /** Public PDF download URL for a published paper (proxied by NEXORA server). */
  paperFileUrl(submissionId: number, upstreamFileUrl?: string | null): string {
    const base = `/api/qbank/papers/${submissionId}/file`;
    return upstreamFileUrl ? `${base}?u=${encodeURIComponent(upstreamFileUrl)}` : base;
  },

  // ---------- Personal bookmarks ----------
  bookmarkToItem(q: {
    id: number;
    course?: { name?: string };
    department?: { name?: string };
    semester?: { name?: string };
    examType?: { name?: string };
  }): QBankBookmark {
    return {
      id: q.id,
      courseName: q.course?.name || 'Unknown course',
      departmentName: q.department?.name || '',
      semesterName: q.semester?.name || '',
      examTypeName: q.examType?.name || '',
      savedAt: new Date().toISOString()
    };
  },

  getBookmarks(userId?: string): QBankBookmark[] {
    return storageService.getQBankBookmarks(userId) as QBankBookmark[];
  },

  isBookmarked(id: number, userId?: string): boolean {
    return this.getBookmarks(userId).some((b) => b.id === id);
  },

  toggleBookmark(item: QBankBookmark, userId?: string): boolean {
    const list = this.getBookmarks(userId);
    const idx = list.findIndex((b) => b.id === item.id);
    if (idx >= 0) {
      list.splice(idx, 1);
      storageService.saveQBankBookmarks(list, userId);
      return false;
    }
    list.unshift(item);
    storageService.saveQBankBookmarks(list.slice(0, 200), userId);
    return true;
  },

  removeBookmark(id: number, userId?: string): void {
    storageService.saveQBankBookmarks(
      this.getBookmarks(userId).filter((b) => b.id !== id),
      userId
    );
  },

  // ---------- Recently viewed ----------
  getRecents(userId?: string): QBankRecentItem[] {
    return storageService.getQBankRecents(userId) as QBankRecentItem[];
  },

  addRecent(item: QBankBookmark, userId?: string): void {
    const list = this.getRecents(userId).filter((r) => r.id !== item.id);
    list.unshift({ ...item, viewedAt: new Date().toISOString() });
    storageService.saveQBankRecents(list.slice(0, 30), userId);
  },

  clearRecents(userId?: string): void {
    storageService.saveQBankRecents([], userId);
  }
};
