export type NavigatorTaskStatus = 'planned' | 'completed' | 'paused';
export interface NavigatorTask {
  id: string;
  course: string;
  planType?: 'semester' | 'course' | 'examination';
  semester?: string;
  examLabel?: string;
  topic: string;
  minutes: number;
  dueDate?: string;
  prerequisites: string[];
  mastery?: number;
  importance?: number;
  status: NavigatorTaskStatus;
  scheduledDate?: string;
  manualDate?: string;
  reason?: string;
  materials?: Array<{ kind: 'document' | 'note' | 'flashcard'; id: string; title: string }>;
  version: number;
}
export interface NavigatorInput {
  tasks: NavigatorTask[];
  startDate: string;
  days: number;
  dailyMinutes: number;
  restDays: number[];
  timeZone: string;
}
export interface NavigatorResult {
  tasks: NavigatorTask[];
  overloadedDates: string[];
  overdueTaskIds: string[];
  blockedTaskIds: string[];
  version: number;
  changes: string[];
  changeHistory?: string[];
  versions?: Array<{ version: number; createdAt: string; changes: string[]; scheduledTasks: Array<{ id: string; date?: string; status: NavigatorTaskStatus }> }>;
}

const dayMs = 86_400_000;
function localDateKey(date: Date): string { return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`; }
function parseDateKey(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number); const result = new Date(Date.UTC(year, month - 1, day, 12));
  return result.getUTCFullYear() === year && result.getUTCMonth() === month - 1 && result.getUTCDate() === day ? result : null;
}

/** Stable transparent priority: lower mastery, earlier deadline, and importance move tasks forward. */
export function navigatorPriority(task: NavigatorTask, today: string): number {
  const due = task.dueDate ? parseDateKey(task.dueDate) : null; const now = parseDateKey(today);
  const daysUntilDue = due && now ? Math.ceil((due.getTime() - now.getTime()) / dayMs) : 365;
  const masteryGap = 1 - Math.max(0, Math.min(1, task.mastery ?? 0.5));
  const importance = Math.max(0, Math.min(1, task.importance ?? 0.5));
  const urgency = daysUntilDue < 0 ? 1 : Math.max(0, 1 - daysUntilDue / 30);
  return masteryGap * 0.5 + urgency * 0.35 + importance * 0.15;
}

export function scheduleNavigator(input: NavigatorInput, previous?: NavigatorResult): NavigatorResult {
  const start = parseDateKey(input.startDate);
  if (!start) throw new Error('Choose a valid local start date.');
  const days = Math.max(1, Math.min(90, Math.floor(input.days)));
  const capacity = Math.max(15, Math.min(720, Math.floor(input.dailyMinutes)));
  const zone = typeof input.timeZone === 'string' && input.timeZone.trim() ? input.timeZone : 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(start); } catch { throw new Error('Choose a valid time zone.'); }
  const taskIds = new Set(input.tasks.map((task) => task.id));
  const graph = new Map(input.tasks.map((task) => [task.id, task.prerequisites.filter((id) => taskIds.has(id))]));
  const temporary = new Set<string>(); const permanent = new Set<string>(); const cycles = new Set<string>();
  const visit = (id: string, path: string[]) => {
    if (temporary.has(id)) { const at = path.indexOf(id); path.slice(at).forEach((item) => cycles.add(item)); return; }
    if (permanent.has(id)) return;
    temporary.add(id); for (const prerequisite of graph.get(id) || []) visit(prerequisite, [...path, id]); temporary.delete(id); permanent.add(id);
  };
  for (const id of graph.keys()) visit(id, [id]);

  const dateKeys = Array.from({ length: days }, (_, index) => { const date = new Date(start); date.setUTCDate(date.getUTCDate() + index); return localDateKey(date); });
  const previousById = new Map((previous?.tasks || []).map((task) => [task.id, task]));
  const tasks = input.tasks.map((task) => {
    const old = previousById.get(task.id);
    return { ...task, status: old?.status === 'completed' ? 'completed' as const : task.status,
      scheduledDate: old?.status === 'completed' ? old.scheduledDate : undefined,
      version: Math.max(task.version || 1, old?.version || 1) + (old ? 1 : 0) };
  });
  const capacityUsed = new Map<string, number>(); const changes: string[] = [];
  const depthMemo = new Map<string, number>();
  const depth = (id: string): number => {
    if (depthMemo.has(id) || cycles.has(id)) return depthMemo.get(id) || 0;
    const value = Math.max(0, ...(graph.get(id) || []).map((dependency) => depth(dependency) + 1));
    depthMemo.set(id, value); return value;
  };
  const eligible = tasks.filter((task) => task.status === 'planned' && !cycles.has(task.id))
    .sort((a, b) => depth(a.id) - depth(b.id) || navigatorPriority(b, input.startDate) - navigatorPriority(a, input.startDate) || a.topic.localeCompare(b.topic));
  const blockedTaskIds = new Set<string>(cycles);
  for (const task of eligible) {
    const existing = previousById.get(task.id);
    const target = existing?.manualDate && dateKeys.includes(existing.manualDate) ? existing.manualDate : task.manualDate && dateKeys.includes(task.manualDate) ? task.manualDate : undefined;
    const candidates = (target ? [target] : dateKeys.filter((date) => !input.restDays.includes((parseDateKey(date)!.getDay()))))
      .filter((date) => !input.restDays.includes(parseDateKey(date)!.getUTCDay()) && (!task.dueDate || task.dueDate < input.startDate || date <= task.dueDate));
    const prerequisiteTasks = task.prerequisites.map((id) => tasks.find((item) => item.id === id)).filter(Boolean) as NavigatorTask[];
    let selected: string | undefined;
    for (const date of candidates) {
      if (prerequisiteTasks.some((dependency) => dependency.status !== 'completed' && (!dependency.scheduledDate || dependency.scheduledDate >= date))) continue;
      const used = capacityUsed.get(date) || 0;
      if (used + task.minutes <= capacity) { selected = date; break; }
      if (target) break;
    }
    if (selected) {
      task.scheduledDate = selected; capacityUsed.set(selected, (capacityUsed.get(selected) || 0) + task.minutes);
      task.reason = task.manualDate || existing?.manualDate ? 'Placed on your manual date override.' : task.dueDate && navigatorPriority(task, input.startDate) > 0.65 ? 'Prioritized for the supplied deadline and mastery gap.' : 'Scheduled by available time, prerequisite order, and mastery gap.';
      if (existing?.scheduledDate && existing.scheduledDate !== selected) changes.push(`${task.topic}: rescheduled from ${existing.scheduledDate} to ${selected} after plan constraints changed.`);
      else if (!existing?.scheduledDate) changes.push(`${task.topic}: added on ${selected}.`);
    } else if (task.dueDate && task.dueDate < input.startDate) {
      task.reason = 'Overdue: add study time or change the date; the planner will not exceed daily capacity.';
    } else if (prerequisiteTasks.length) {
      blockedTaskIds.add(task.id); task.reason = 'Waiting for its prerequisite task to be completed first.';
    } else {
      task.reason = target ? 'Your manual override conflicts with rest-day or daily-capacity constraints.' : 'No available capacity before the selected plan window ends.';
    }
  }
  const overdueTaskIds = tasks.filter((task) => task.status !== 'completed' && task.dueDate && task.dueDate < input.startDate).map((task) => task.id);
  const overloadedDates = dateKeys.filter((date) => (capacityUsed.get(date) || 0) > capacity);
  const version = (previous?.version || 0) + 1;
  const versions = [...(previous?.versions || []), { version, createdAt: new Date().toISOString(), changes: changes.slice(),
    scheduledTasks: tasks.map((task) => ({ id: task.id, date: task.scheduledDate, status: task.status })) }].slice(-30);
  return { tasks, overdueTaskIds, blockedTaskIds: [...blockedTaskIds], overloadedDates, version, changes,
    changeHistory: [...(previous?.changeHistory || []), ...changes].slice(-100), versions };
}

export function linkNavigatorMaterials(topic: string, materials: NavigatorTask['materials'] = []): NonNullable<NavigatorTask['materials']> {
  const terms = topic.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((term) => term.length >= 4);
  return materials.filter((item) => terms.some((term) => item.title.toLocaleLowerCase().includes(term))).slice(0, 6);
}
