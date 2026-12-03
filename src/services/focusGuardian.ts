export interface FocusGuardianSample { id: string; startedAt: string; endedAt: string; visibleSeconds: number; interruptionCount: number; selfReportedFocus?: 'low'|'medium'|'high'; taskProgressRecorded?: boolean }
export interface FocusGuardianState { enabled: boolean; samples: FocusGuardianSample[] }
export const focusGuardianStorageKey = (ownerId: string) => `nexora_focus_guardian_v1:${encodeURIComponent(ownerId)}`;
export function visibleDeltaSeconds(lastTickAt: number, now: number, wasVisible: boolean): number {
  if (!wasVisible) return 0;
  return Math.min(15, Math.max(0, Math.floor((now - lastTickAt) / 1000)));
}
export function readFocusGuardianState(storage: Pick<Storage,'getItem'>, ownerId: string): FocusGuardianState {
  try { const value = JSON.parse(storage.getItem(focusGuardianStorageKey(ownerId)) || 'null'); return value && Array.isArray(value.samples) ? { enabled: Boolean(value.enabled), samples: value.samples.filter((row: any) => row && typeof row.id === 'string').slice(-100) } : { enabled: false, samples: [] }; }
  catch { return { enabled: false, samples: [] }; }
}
export function deleteFocusGuardianState(storage: Pick<Storage,'removeItem'>, ownerId: string): void { storage.removeItem(focusGuardianStorageKey(ownerId)); }
