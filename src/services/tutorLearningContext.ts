import { learningIntelligence, type LearningEvent, type TopicMasteryState, type PersistentStudentMemory } from './learningIntelligence';
import { rankLearningMemories } from './nali';
import { storageService } from './storage';

type Snapshot = { events: LearningEvent[]; mastery: TopicMasteryState[]; memories: PersistentStudentMemory[] };
const snapshots = new Map<string, { value?: Snapshot; updated: number; pending?: Promise<void> }>();
const TTL = 60_000;
export function clearTutorLearningSnapshots() { snapshots.clear(); }

/** Personalization is optional. Refresh in the background and use available evidence now. */
export function tutorLearningSnapshot(ownerId: string, query: string, courseId?: string, topicId?: string): Snapshot {
  if (!ownerId || storageService.getProfile()?.id !== ownerId) return { events: [], mastery: [], memories: [] };
  let entry = snapshots.get(ownerId);
  if (!entry) {
    if (snapshots.size >= 8) snapshots.delete(snapshots.keys().next().value!);
    entry = { updated: 0 };
    snapshots.set(ownerId, entry);
  }
  if (!entry.pending && Date.now() - entry.updated > TTL) {
    const target = entry;
    target.pending = Promise.allSettled([
      learningIntelligence.getPersistentLearningSignals(ownerId),
      learningIntelligence.getPersistentMemories(50)
    ]).then(([signals, memories]) => {
      if (storageService.getProfile()?.id !== ownerId) return;
      if (signals.status === 'fulfilled' && memories.status === 'fulfilled') {
        target.value = { ...signals.value, memories: memories.value };
      }
      target.updated = Date.now();
    }).catch(() => { target.updated = Date.now(); }).finally(() => { target.pending = undefined; });
  }
  const value = entry.value || {
    events: learningIntelligence.getEvents().filter(event => event.studentId === ownerId).slice(-120),
    mastery: learningIntelligence.getMastery(),
    memories: []
  };
  return { ...value, memories: rankLearningMemories(value.memories, query, courseId, topicId, 8) };
}
