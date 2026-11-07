import {
  RoutineDepartment,
  RoutineSectionIndex,
  RoutineEntry,
  RoutineSelection,
  PersonalExam,
  StudyBlock
} from '../types';
import { storageService } from './storage';

/**
 * DIU Class Routine client.
 * Schedule data ships as static JSON generated from the pbs002-s/diu-routine
 * dataset (originally scraped from https://routine.diuhub.bd). It is loaded
 * lazily per department from /diu-routine/*. Never fabricates entries —
 * departments without published data simply return empty lists.
 */

export const ROUTINE_SOURCE = {
  name: 'routine.diuhub.bd',
  repo: 'https://github.com/pbs002-s/diu-routine'
};

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const deptsCache: { data: RoutineDepartment[]; ts: number } = { data: [], ts: 0 };
const DEPTS_TTL = 10 * 60 * 1000;
let deptsPromise: Promise<RoutineDepartment[]> | null = null;
let indexPromise: Promise<RoutineSectionIndex[]> | null = null;
const deptRoutinesCache = new Map<string, Promise<Record<string, RoutineEntry[]>>>();

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Routine data request failed (${res.status})`);
  return res.json() as Promise<T>;
}

function deptFileName(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'misc';
}

export const routineService = {
  source: ROUTINE_SOURCE,

  async getDepartments(): Promise<RoutineDepartment[]> {
    if (deptsCache.ts && Date.now() - deptsCache.ts < DEPTS_TTL) {
      return deptsCache.data;
    }
    if (!deptsPromise) {
      deptsPromise = fetchJson<RoutineDepartment[]>('/diu-routine/departments.json')
        .then((d) => {
          deptsCache.data = d;
          deptsCache.ts = Date.now();
          return d;
        })
        .catch((e) => {
          deptsPromise = null;
          throw e;
        });
    }
    return deptsPromise;
  },

  async getSectionIndex(): Promise<RoutineSectionIndex[]> {
    if (!indexPromise) {
      indexPromise = fetchJson<RoutineSectionIndex[]>('/diu-routine/sections-index.json').catch((e) => {
        indexPromise = null;
        throw e;
      });
    }
    return indexPromise;
  },

  async getSectionsForDepartment(deptCode: string): Promise<RoutineSectionIndex[]> {
    const index = await this.getSectionIndex();
    return index.filter((s) => s.deptCode === deptCode.toUpperCase());
  },

  async getRoutineForTag(tag: string, deptCode?: string): Promise<RoutineEntry[]> {
    const code = (deptCode || tag.split('_')[0] || '').toUpperCase();
    let promise = deptRoutinesCache.get(code);
    if (!promise) {
      promise = fetchJson<Record<string, RoutineEntry[]>>(`/diu-routine/routines/${deptFileName(code)}.json`).catch((e) => {
        deptRoutinesCache.delete(code);
        throw e;
      });
      deptRoutinesCache.set(code, promise);
    }
    const map = await promise;
    return map[tag] || [];
  },

  /** Entries for a saved selection, or [] when nothing is selected/found. */
  async getEntriesForSelection(sel: RoutineSelection | null): Promise<{ entries: RoutineEntry[]; section?: RoutineSectionIndex }> {
    if (!sel?.tag) return { entries: [] };
    const [entries, index] = await Promise.all([
      this.getRoutineForTag(sel.tag, sel.deptCode),
      this.getSectionIndex().catch(() => [] as RoutineSectionIndex[])
    ]);
    const section = index.find((s) => s.tag === sel.tag);
    return { entries, section };
  },

  // ---------- Time helpers ----------
  formatMinutes(min: number | null | undefined, is24Hour = false): string {
    if (min == null || isNaN(min)) return '--:--';
    const h = Math.floor(min / 60) % 24;
    const m = min % 60;
    if (is24Hour) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const period = h >= 12 ? 'PM' : 'AM';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:${String(m).padStart(2, '0')} ${period}`;
  },

  todayIndex(now = new Date()): number {
    return now.getDay(); // 0=Sunday matches weekday_index
  },

  entriesForWeekday(entries: RoutineEntry[], dayIndex: number): RoutineEntry[] {
    return entries
      .filter((e) => e.w === dayIndex)
      .sort((a, b) => (a.s ?? 0) - (b.s ?? 0));
  },

  /** Classes happening right now. */
  currentClasses(entries: RoutineEntry[], now = new Date()): RoutineEntry[] {
    const mins = now.getHours() * 60 + now.getMinutes();
    return this.entriesForWeekday(entries, this.todayIndex(now)).filter(
      (e) => e.s != null && e.e != null && e.s <= mins && mins < e.e
    );
  },

  /** Next upcoming class across the week (wraps to next week). */
  nextClass(entries: RoutineEntry[], now = new Date()): { entry: RoutineEntry; startsAt: Date; dayOffset: number } | null {
    const today = this.todayIndex(now);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    let best: { entry: RoutineEntry; startsAt: Date; dayOffset: number } | null = null;
    for (let offset = 0; offset < 7; offset++) {
      const dayIdx = (today + offset) % 7;
      for (const e of this.entriesForWeekday(entries, dayIdx)) {
        if (e.s == null) continue;
        if (offset === 0 && e.s <= nowMins) continue;
        const startsAt = new Date(now);
        startsAt.setDate(now.getDate() + offset);
        startsAt.setHours(Math.floor(e.s / 60), e.s % 60, 0, 0);
        if (!best || startsAt.getTime() < best.startsAt.getTime()) {
          best = { entry: e, startsAt, dayOffset: offset };
        }
      }
    }
    return best;
  },

  /** Overlapping class pairs on the same day — honest conflict detection on real data. */
  detectConflicts(entries: RoutineEntry[]): Array<{ day: number; a: RoutineEntry; b: RoutineEntry }> {
    const conflicts: Array<{ day: number; a: RoutineEntry; b: RoutineEntry }> = [];
    for (let d = 0; d < 7; d++) {
      const day = this.entriesForWeekday(entries, d);
      for (let i = 0; i < day.length; i++) {
        for (let j = i + 1; j < day.length; j++) {
          const a = day[i];
          const b = day[j];
          if (a.s == null || a.e == null || b.s == null || b.e == null) continue;
          if (a.s < b.e && b.s < a.e) conflicts.push({ day: d, a, b });
        }
      }
    }
    return conflicts;
  },

  /** Conflicts between personal study blocks and class entries on the same weekday. */
  detectStudyConflicts(entries: RoutineEntry[], blocks: StudyBlock[]): Array<{ block: StudyBlock; entry: RoutineEntry; day: number }> {
    const out: Array<{ block: StudyBlock; entry: RoutineEntry; day: number }> = [];
    for (const block of blocks) {
      for (const e of this.entriesForWeekday(entries, block.dayOfWeek)) {
        if (e.s == null || e.e == null) continue;
        if (block.startMin < e.e && e.s < block.endMin) {
          out.push({ block, entry: e, day: block.dayOfWeek });
        }
      }
    }
    return out;
  },

  // ---------- Personal data (per student) ----------
  getSelection(userId?: string): RoutineSelection | null {
    return storageService.getRoutineSelection(userId);
  },
  saveSelection(sel: RoutineSelection | null, userId?: string): void {
    storageService.saveRoutineSelection(sel, userId);
  },

  getPersonalExams(userId?: string): PersonalExam[] {
    return storageService.getPersonalExams(userId);
  },
  savePersonalExams(exams: PersonalExam[], userId?: string): void {
    storageService.savePersonalExams(exams, userId);
  },

  getStudyBlocks(userId?: string): StudyBlock[] {
    return storageService.getStudyBlocks(userId);
  },
  saveStudyBlocks(blocks: StudyBlock[], userId?: string): void {
    storageService.saveStudyBlocks(blocks, userId);
  },

  /** Generate an .ics file download so students can import into Google Calendar. */
  exportWeekToICS(entries: RoutineEntry[], selectionLabel: string): void {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const fmt = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//NEXORA//DIU Routine//EN',
      'CALSCALE:GREGORIAN'
    ];
    // Emit occurrences for the next 8 weeks
    for (let week = 0; week < 8; week++) {
      for (let d = 0; d < 7; d++) {
        for (const e of this.entriesForWeekday(entries, d)) {
          if (e.s == null || e.e == null) continue;
          const start = new Date(now);
          start.setDate(now.getDate() + ((d - now.getDay() + 7) % 7) + week * 7);
          start.setHours(Math.floor(e.s / 60), e.s % 60, 0, 0);
          const end = new Date(now);
          end.setDate(now.getDate() + ((d - now.getDay() + 7) % 7) + week * 7);
          end.setHours(Math.floor(e.e / 60), e.e % 60, 0, 0);
          lines.push('BEGIN:VEVENT');
          lines.push(`UID:${e.c}-${d}-${week}-${start.getTime()}@nexora`);
          lines.push(`DTSTAMP:${fmt(now)}`);
          lines.push(`DTSTART:${fmt(start)}`);
          lines.push(`DTEND:${fmt(end)}`);
          lines.push(`SUMMARY:${e.c} — ${e.t}`.replace(/,/g, ';'));
          const loc = [e.r ? `Room ${e.r}` : '', e.b || '', selectionLabel].filter(Boolean).join(', ');
          if (loc) lines.push(`LOCATION:${loc}`.replace(/,/g, '\\,'));
          if (e.f) lines.push(`DESCRIPTION:Faculty: ${e.f}`.replace(/,/g, ';'));
          lines.push('END:VEVENT');
        }
      }
    }
    lines.push('END:VCALENDAR');
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `diu-routine-${selectionLabel.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }
};
