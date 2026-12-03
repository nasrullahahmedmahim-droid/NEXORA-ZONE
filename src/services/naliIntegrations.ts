import type { NaliModule } from './nali';

export type NaliPlannedModule = Extract<NaliModule, 'booknote' | 'study_locker' | 'pomodoro' | 'viva' | 'mistake_dna' | 'focus_guardian' | 'academic_navigator'>;
export type NaliIntegrationId = NaliModule;
export type NaliFeatureFlag = `${NaliPlannedModule}_signals`;

export interface NaliIntegrationDefinition {
  id: NaliIntegrationId;
  status: 'active' | 'planned';
  featureFlag?: NaliFeatureFlag;
  emitsLearningEvents: boolean;
  consumesRecommendations: boolean;
}

/** Registry describes current integrations without coupling them to NALI internals. */
export const NALI_INTEGRATIONS: Readonly<Record<NaliIntegrationId, NaliIntegrationDefinition>> = Object.freeze({
  tutor: { id: 'tutor', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  rag: { id: 'rag', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  flashcards: { id: 'flashcards', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  notes: { id: 'notes', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  exam: { id: 'exam', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  coding: { id: 'coding', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  library: { id: 'library', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  onlyoffice: { id: 'onlyoffice', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  canva: { id: 'canva', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  study: { id: 'study', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  classroom: { id: 'classroom', status: 'active', emitsLearningEvents: true, consumesRecommendations: true },
  booknote: { id: 'booknote', status: 'active', featureFlag: 'booknote_signals', emitsLearningEvents: true, consumesRecommendations: false },
  study_locker: { id: 'study_locker', status: 'active', featureFlag: 'study_locker_signals', emitsLearningEvents: true, consumesRecommendations: false },
  pomodoro: { id: 'pomodoro', status: 'planned', featureFlag: 'pomodoro_signals', emitsLearningEvents: false, consumesRecommendations: false },
  viva: { id: 'viva', status: 'planned', featureFlag: 'viva_signals', emitsLearningEvents: false, consumesRecommendations: false },
  mistake_dna: { id: 'mistake_dna', status: 'planned', featureFlag: 'mistake_dna_signals', emitsLearningEvents: false, consumesRecommendations: false },
  focus_guardian: { id: 'focus_guardian', status: 'active', featureFlag: 'focus_guardian_signals', emitsLearningEvents: true, consumesRecommendations: false },
  academic_navigator: { id: 'academic_navigator', status: 'planned', featureFlag: 'academic_navigator_signals', emitsLearningEvents: false, consumesRecommendations: false }
});

/** Future module signals stay opt-in. Existing NALI paths do not depend on these flags. */
export const NALI_FEATURE_FLAGS: Readonly<Record<NaliFeatureFlag, boolean>> = Object.freeze({
  booknote_signals: true,
  study_locker_signals: true,
  pomodoro_signals: false,
  viva_signals: false,
  mistake_dna_signals: false,
  focus_guardian_signals: true,
  academic_navigator_signals: false
});

export function isNaliFeatureEnabled(flag: NaliFeatureFlag, overrides: Partial<Record<NaliFeatureFlag, boolean>> = {}): boolean {
  return overrides[flag] ?? NALI_FEATURE_FLAGS[flag];
}

export function getNaliIntegration(id: NaliIntegrationId): NaliIntegrationDefinition {
  return NALI_INTEGRATIONS[id];
}
