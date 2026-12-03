import test from 'node:test';
import assert from 'node:assert/strict';
import { linkNavigatorMaterials, scheduleNavigator } from '../src/services/academicNavigator';
import type { NavigatorTask } from '../src/services/academicNavigator';

const task = (id: string, extra: Partial<NavigatorTask> = {}): NavigatorTask => ({ id, course: 'Math', topic: id, minutes: 30, prerequisites: [], mastery: 0.5, importance: 0.5, status: 'planned', version: 1, ...extra });
const input = (tasks: NavigatorTask[], extra: Partial<Parameters<typeof scheduleNavigator>[0]> = {}) => ({ tasks, startDate: '2026-12-02', days: 7, dailyMinutes: 60, restDays: [0], timeZone: 'Asia/Dhaka', ...extra });

test('planner respects rest days, daily capacity, and prerequisites', () => {
  const result = scheduleNavigator(input([task('base'), task('advanced', { prerequisites: ['base'] }), task('other') ]));
  const base = result.tasks.find((item) => item.id === 'base')!; const advanced = result.tasks.find((item) => item.id === 'advanced')!;
  assert.ok(base.scheduledDate);
  assert.ok(advanced.scheduledDate && advanced.scheduledDate > base.scheduledDate!);
  assert.ok(result.tasks.every((item) => !item.scheduledDate || new Date(`${item.scheduledDate}T12:00:00`).getDay() !== 0));
  assert.ok(result.tasks.filter((item) => item.scheduledDate === base.scheduledDate).reduce((sum, item) => sum + item.minutes, 0) <= 60);
});

test('planner detects cycles, missed deadlines, invalid dates, and invalid time zones', () => {
  const cycle = scheduleNavigator(input([task('a', { prerequisites: ['b'] }), task('b', { prerequisites: ['a'] })]));
  assert.deepEqual(new Set(cycle.blockedTaskIds), new Set(['a', 'b']));
  assert.equal(scheduleNavigator(input([task('late', { dueDate: '2026-12-01' })])).overdueTaskIds[0], 'late');
  assert.throws(() => scheduleNavigator(input([task('x')], { startDate: '2026-02-30' })), /valid local start date/);
  assert.throws(() => scheduleNavigator(input([task('x')], { timeZone: 'Mars/Phobos' })), /valid time zone/);
});

test('planner preserves completed tasks, manual overrides, task edits, and schedule versions', () => {
  const prior = scheduleNavigator(input([task('complete', { status: 'completed', scheduledDate: '2026-12-01' }), task('move', { manualDate: '2026-12-04' })]));
  const next = scheduleNavigator(input([task('complete'), task('move', { minutes: 45, manualDate: '2026-12-04' })]), prior);
  assert.equal(next.tasks.find((item) => item.id === 'complete')?.status, 'completed');
  assert.equal(next.tasks.find((item) => item.id === 'move')?.scheduledDate, '2026-12-04');
  assert.equal(next.version, 2);
  assert.equal(next.versions?.length, 2);
  assert.equal(next.tasks.find((item) => item.id === 'move')?.minutes, 45);
});

test('planner does not invent unavailable materials', () => {
  assert.deepEqual(linkNavigatorMaterials('quantum mechanics', [{ kind: 'document', id: '1', title: 'Linear algebra notes' }]), []);
  assert.equal(linkNavigatorMaterials('linear algebra', [{ kind: 'document', id: '1', title: 'Linear algebra notes' }]).length, 1);
});
