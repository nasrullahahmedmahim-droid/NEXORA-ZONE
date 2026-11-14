export type ClassroomRole = 'host' | 'teacher' | 'student';
export interface ClassroomAuthorizationRecord {
  userId: string;
  role: ClassroomRole;
  leftAt: string | null;
  canShareScreen: boolean;
  canEditBoard: boolean;
}

/** Authorization is derived from the persisted membership row, never request input. */
export function isActiveMember(member: ClassroomAuthorizationRecord | null | undefined, userId: string): member is ClassroomAuthorizationRecord {
  return Boolean(member && member.userId === userId && member.leftAt === null);
}
export function canManageClassroom(member: ClassroomAuthorizationRecord | null | undefined, userId: string): boolean {
  return isActiveMember(member, userId) && (member.role === 'host' || member.role === 'teacher');
}
export function canEndClassroom(member: ClassroomAuthorizationRecord | null | undefined, userId: string): boolean {
  return isActiveMember(member, userId) && member.role === 'host';
}
export function canPublishScreen(member: ClassroomAuthorizationRecord | null | undefined, userId: string): boolean {
  return isActiveMember(member, userId) && (member.role === 'host' || member.role === 'teacher' || member.canShareScreen);
}
export function canEditClassroomBoard(member: ClassroomAuthorizationRecord | null | undefined, userId: string): boolean {
  return isActiveMember(member, userId) && (member.role === 'host' || member.role === 'teacher' || member.canEditBoard);
}
export function isMeetingCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-HJ-NP-Z2-9]{8}$/.test(value);
}
