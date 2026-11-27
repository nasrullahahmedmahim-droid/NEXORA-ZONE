import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditClassroomBoard, canEndClassroom, canManageClassroom, canPublishScreen, isActiveMember, isMeetingCode } from '../src/server/classroomAuthorization';
import { canEditPresentedBoard } from '../src/services/classroom';
import { appPathForTab, resolveAppRoute } from '../src/services/appRouting';
import { containedMediaRect, isValidAnnotationSnapshot, normalizedMediaPoint, shouldApplyAnnotationSnapshot } from '../src/services/screenAnnotationGeometry';

const host = { userId: 'teacher-1', role: 'host' as const, leftAt: null, canShareScreen: false, canEditBoard: false };
const student = { userId: 'student-1', role: 'student' as const, leftAt: null, canShareScreen: false, canEditBoard: false };

test('only active persisted host and teacher memberships can manage presentation state', () => {
  assert.equal(canManageClassroom(host, 'teacher-1'), true);
  assert.equal(canManageClassroom({ ...student, role: 'teacher' }, 'student-1'), true);
  assert.equal(canManageClassroom(student, 'student-1'), false);
  assert.equal(canManageClassroom(host, 'attacker'), false);
  assert.equal(canManageClassroom({ ...host, leftAt: new Date().toISOString() }, 'teacher-1'), false);
});

test('only the active host can end a room', () => {
  assert.equal(canEndClassroom(host, 'teacher-1'), true);
  assert.equal(canEndClassroom({ ...student, role: 'teacher' }, 'student-1'), false);
  assert.equal(canEndClassroom(student, 'student-1'), false);
});

test('screen and board publishing use membership grants rather than frontend role flags', () => {
  assert.equal(canPublishScreen(host, 'teacher-1'), true);
  assert.equal(canPublishScreen(student, 'student-1'), false);
  assert.equal(canPublishScreen({ ...student, canShareScreen: true }, 'student-1'), true);
  assert.equal(canEditClassroomBoard(student, 'student-1'), false);
  assert.equal(canEditClassroomBoard({ ...student, canEditBoard: true }, 'student-1'), true);
});

test('presented Smart Board modes enforce host, viewer, and granted collaborator access', () => {
  assert.equal(canEditPresentedBoard('teacher_only', 'host', false), true);
  assert.equal(canEditPresentedBoard('teacher_only', 'teacher', false), true);
  assert.equal(canEditPresentedBoard('teacher_only', 'student', true), false);
  assert.equal(canEditPresentedBoard('view_only', 'host', false), true);
  assert.equal(canEditPresentedBoard('view_only', 'teacher', false), true);
  assert.equal(canEditPresentedBoard('view_only', 'student', true), false);
  assert.equal(canEditPresentedBoard('collaborative', 'teacher', false), true);
  assert.equal(canEditPresentedBoard('collaborative', 'student', true), true);
  assert.equal(canEditPresentedBoard('collaborative', 'student', false), false);
});

test('major pages resolve to independent routes and classroom links preserve meeting codes', () => {
  assert.deepEqual(resolveAppRoute('/study-ai'), { tab: 'study' });
  assert.deepEqual(resolveAppRoute('/smartboard'), { tab: 'meet' });
  assert.deepEqual(resolveAppRoute('/messages'), { tab: 'messages' });
  assert.deepEqual(resolveAppRoute('/classroom/ABCD2345'), { tab: 'classroom', meetingId: 'ABCD2345' });
  assert.equal(appPathForTab('classroom', '/classroom/ABCD2345'), '/classroom/ABCD2345');
  assert.equal(appPathForTab('profile'), '/profile');
});

test('room membership and invite-code validation reject inactive users and malformed codes', () => {
  assert.equal(isActiveMember(student, 'student-1'), true);
  assert.equal(isActiveMember({ ...student, leftAt: '2026-11-14T00:00:00Z' }, 'student-1'), false);
  assert.equal(isMeetingCode('ABCD2345'), true);
  assert.equal(isMeetingCode('ABC012345'), false);
  assert.equal(isMeetingCode('ABCIO234'), false);
  assert.equal(isMeetingCode(''), false);
});

test('annotation points stay normalized across resize and ignore letterbox bars', () => {
  assert.deepEqual(containedMediaRect(100, 100, 160, 90), { left: 0, top: 21.875, width: 100, height: 56.25 });
  assert.deepEqual(normalizedMediaPoint(50, 50, { left: 0, top: 0, width: 100, height: 100 }, 160, 90), { x: 0.5, y: 0.5 });
  assert.equal(normalizedMediaPoint(50, 10, { left: 0, top: 0, width: 100, height: 100 }, 160, 90), null);
  assert.deepEqual(normalizedMediaPoint(490, 290, { left: 10, top: 20, width: 960, height: 540 }, 1920, 1080), { x: 0.5, y: 0.5 });
});

test('annotation recovery applies newer states and rejects stale presentation snapshots', () => {
  assert.equal(shouldApplyAnnotationSnapshot(7, 4, 7, 3), false);
  assert.equal(shouldApplyAnnotationSnapshot(7, 4, 7, 5), true);
  assert.equal(shouldApplyAnnotationSnapshot(7, 4, 8, 0), true);
});

test('annotation snapshots validate tool data and normalized points before persistence', () => {
  assert.equal(isValidAnnotationSnapshot([{ id: 'a', tool: 'arrow', color: '#ff3366', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }]), true);
  assert.equal(isValidAnnotationSnapshot([{ id: 'b', tool: 'text', text: 'Hi', color: '#eeeeee', points: [{ x: 0.4, y: 0.5 }] }]), true);
  assert.equal(isValidAnnotationSnapshot([{ id: 'c', tool: 'pen', color: '#ffffff', points: [{ x: 1.2, y: 0.5 }] }]), false);
  assert.equal(isValidAnnotationSnapshot([{ id: 'd', tool: 'text', text: 'x'.repeat(501), color: '#ffffff', points: [{ x: 0.5, y: 0.5 }] }]), false);
});
