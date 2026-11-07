import { supabase } from './supabase';
import type { CodingLanguage, CodingProject, CodingSubmission, CodingTestCase, CodingExecutionStatus, CodingResult } from './codingExecution';

const GUEST_PROJECTS_KEY = 'nexora_coding_projects_guest';
const GUEST_SUBMISSIONS_KEY = 'nexora_coding_submissions_guest';

function localKey(userId: string, kind: 'projects' | 'submissions') {
  return `nexora_coding_${kind}_${userId === 'guest' ? 'guest' : encodeURIComponent(userId)}`;
}

function readGuest<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; }
  catch { return fallback; }
}
function writeGuest<T>(key: string, value: T) { localStorage.setItem(key, JSON.stringify(value)); }
function newId() { return crypto.randomUUID(); }
function cleanTitle(title: string) { const value = title.trim().slice(0, 100); if (!value) throw new Error('Project title is required.'); return value; }

async function verifyUser(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured; saved projects are stored in this browser only.');
  const { data, error } = await supabase.auth.getUser();
  if (error || data.user?.id !== userId) throw new Error('Sign in again to save code to your account.');
}

export const codingLabService = {
  async listProjects(userId: string): Promise<CodingProject[]> {
    if (userId === 'guest') return readGuest<CodingProject[]>(GUEST_PROJECTS_KEY, []);
    await verifyUser(userId);
    const { data, error } = await supabase!.from('coding_projects').select('*').eq('user_id', userId).order('updated_at', { ascending: false });
    if (error) {
      if (/schema cache|does not exist|could not find the table/i.test(error.message)) return readGuest<CodingProject[]>(localKey(userId, 'projects'), []);
      throw new Error(`Could not load coding projects: ${error.message}`);
    }
    return (data || []) as CodingProject[];
  },

  async saveProject(userId: string, project: Pick<CodingProject, 'id' | 'title' | 'language' | 'source_code' | 'stdin' | 'test_cases'>): Promise<CodingProject> {
    const now = new Date().toISOString();
    const title = cleanTitle(project.title);
    if (userId === 'guest') {
      const items = readGuest<CodingProject[]>(GUEST_PROJECTS_KEY, []);
      const prior = items.find((item) => item.id === project.id);
      const saved: CodingProject = { ...project, title, user_id: 'guest', created_at: prior?.created_at || now, updated_at: now };
      writeGuest(GUEST_PROJECTS_KEY, [saved, ...items.filter((item) => item.id !== project.id)]);
      return saved;
    }
    await verifyUser(userId);
    const { data, error } = await supabase!.from('coding_projects').upsert({
      id: project.id, user_id: userId, title, language: project.language, source_code: project.source_code,
      stdin: project.stdin, test_cases: project.test_cases, updated_at: now
    }, { onConflict: 'id' }).select('*').single();
    if (error) {
      if (/schema cache|does not exist|could not find the table/i.test(error.message)) {
        const items = readGuest<CodingProject[]>(localKey(userId, 'projects'), []);
        const prior = items.find((item) => item.id === project.id);
        const saved: CodingProject = { ...project, title, user_id: userId, created_at: prior?.created_at || now, updated_at: now };
        writeGuest(localKey(userId, 'projects'), [saved, ...items.filter((item) => item.id !== project.id)]);
        return saved;
      }
      throw new Error(`Could not save project: ${error.message}`);
    }
    return data as CodingProject;
  },

  async deleteProject(userId: string, id: string) {
    if (userId === 'guest') {
      writeGuest(GUEST_PROJECTS_KEY, readGuest<CodingProject[]>(GUEST_PROJECTS_KEY, []).filter((item) => item.id !== id));
      return;
    }
    await verifyUser(userId);
    const { error } = await supabase!.from('coding_projects').delete().eq('id', id).eq('user_id', userId);
    if (error) {
      if (/schema cache|does not exist|could not find the table/i.test(error.message)) {
        writeGuest(localKey(userId, 'projects'), readGuest<CodingProject[]>(localKey(userId, 'projects'), []).filter((item) => item.id !== id));
        return;
      }
      throw new Error(`Could not delete project: ${error.message}`);
    }
  },

  async addSubmission(userId: string, projectId: string | null, language: CodingLanguage, result: CodingResult): Promise<void> {
    const submission: CodingSubmission = {
      id: newId(), project_id: projectId, language, status: result.status, stdout: result.stdout, stderr: result.stderr,
      diagnostics: result.diagnostics, provider: result.provider, duration_ms: result.durationMs,
      exit_code: result.exitCode, created_at: new Date().toISOString()
    };
    if (userId === 'guest') {
      const items = readGuest<CodingSubmission[]>(GUEST_SUBMISSIONS_KEY, []);
      writeGuest(GUEST_SUBMISSIONS_KEY, [submission, ...items].slice(0, 25));
      return;
    }
    await verifyUser(userId);
    const { error } = await supabase!.from('coding_submissions').insert({
      user_id: userId, project_id: projectId, language, status: result.status, stdout: result.stdout,
      stderr: result.stderr, diagnostics: result.diagnostics, provider: result.provider,
      duration_ms: result.durationMs, exit_code: result.exitCode
    });
    if (error) {
      if (/schema cache|does not exist|could not find the table/i.test(error.message)) {
        const items = readGuest<CodingSubmission[]>(localKey(userId, 'submissions'), []);
        writeGuest(localKey(userId, 'submissions'), [submission, ...items].slice(0, 25));
        return;
      }
      throw new Error(`The program ran, but submission history could not be saved: ${error.message}`);
    }
  },

  async listSubmissions(userId: string, projectId: string | null): Promise<CodingSubmission[]> {
    if (userId === 'guest') return readGuest<CodingSubmission[]>(GUEST_SUBMISSIONS_KEY, []).filter((item) => !projectId || item.project_id === projectId).slice(0, 25);
    await verifyUser(userId);
    let query = supabase!.from('coding_submissions').select('id,project_id,language,status,stdout,stderr,diagnostics,provider,duration_ms,exit_code,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(25);
    if (projectId) query = query.eq('project_id', projectId);
    const { data, error } = await query;
    if (error) {
      if (/schema cache|does not exist|could not find the table/i.test(error.message)) return readGuest<CodingSubmission[]>(localKey(userId, 'submissions'), []).filter((item) => !projectId || item.project_id === projectId).slice(0, 25);
      throw new Error(`Could not load submission history: ${error.message}`);
    }
    return (data || []) as CodingSubmission[];
  },

  createProject(language: CodingLanguage, userId: string, title: string, source: string, stdin = '', testCases: CodingTestCase[] = []): CodingProject {
    const now = new Date().toISOString();
    return { id: newId(), user_id: userId, title, language, source_code: source, stdin, test_cases: testCases, created_at: now, updated_at: now };
  }
};

export const codingStarterCode: Record<CodingLanguage, string> = {
  c: '#include <stdio.h>\n\nint main(void) {\n    int value;\n    if (scanf("%d", &value) != 1) {\n        printf("Enter an integer through stdin\\n");\n        return 0;\n    }\n    printf("You entered: %d\\n", value);\n    return 0;\n}\n',
  cpp: '#include <iostream>\n#include <vector>\n#include <algorithm>\n\nint main() {\n    int n;\n    if (!(std::cin >> n)) return 0;\n    std::vector<int> values(n);\n    for (int& value : values) std::cin >> value;\n    std::sort(values.begin(), values.end());\n    for (int value : values) std::cout << value << \' \' ;\n    std::cout << \'\\n\';\n    return 0;\n}\n',
  python: 'print("Hello NEXORA")\n'
};

export const codingPracticeProblems = [
  { id: 'binary-search', title: 'Binary Search', difficulty: 'Beginner', topic: 'Arrays', description: 'Read n, then n sorted integers, then a target. Print its zero-based index, or -1 when the target is absent.', stdin: '5\n1 3 5 7 9\n7\n', expected: '3' },
  { id: 'factorial', title: 'Factorial', difficulty: 'Beginner', topic: 'Functions & Recursion', description: 'Read n (0 ≤ n ≤ 12) and print n! using a function.', stdin: '5\n', expected: '120' },
  { id: 'matrix-multiply', title: 'Matrix Multiplication', difficulty: 'Intermediate', topic: '2D Arrays', description: 'Read dimensions r, k, c, followed by an r×k matrix and a k×c matrix. Print their product row by row.', stdin: '2 2 2\n1 2\n3 4\n5 6\n7 8\n', expected: '19 22\n43 50' },
  { id: 'merge-sort', title: 'Merge Sort', difficulty: 'Intermediate', topic: 'Sorting', description: 'Read n and n integers, sort them in ascending order using merge sort, and print one space-separated line.', stdin: '6\n9 2 7 4 1 5\n', expected: '1 2 4 5 7 9' },
  { id: 'linked-list-reverse', title: 'Reverse a Linked List', difficulty: 'Advanced', topic: 'Pointers & Data Structures', description: 'Read n and n integer values, build a singly linked list, reverse its links in place, then print the reversed values.', stdin: '5\n1 2 3 4 5\n', expected: '5 4 3 2 1' }
];
