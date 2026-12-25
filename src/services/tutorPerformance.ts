import type { TutorIntent } from './tutorRequestRouting';

type Sample = { totalMs: number; firstTokenMs?: number };
const samples = new Map<TutorIntent, Sample[]>();
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : undefined;
};

/** Opt in with sessionStorage.nexora_tutor_perf = '1'. Never records prompts. */
export function createTutorTrace(intent: TutorIntent, requestId: string) {
  let enabled = false;
  try { enabled = sessionStorage.getItem('nexora_tutor_perf') === '1'; } catch {}
  const start = performance.now();
  const stages: Record<string, number> = {};
  let ended = false;
  const mark = (stage: string) => {
    if (enabled && stages[stage] === undefined) stages[stage] = Math.round((performance.now() - start) * 10) / 10;
  };
  return {
    mark,
    finish: (outcome: 'complete' | 'failed' | 'cancelled') => {
      if (!enabled || ended) return;
      ended = true;
      mark('finished');
      const totalMs = stages.finished;
      const firstTokenMs = stages.firstToken;
      const recent = samples.get(intent) || [];
      recent.push({ totalMs, firstTokenMs });
      if (recent.length > 100) recent.shift();
      samples.set(intent, recent);
      const totals = recent.map(s => s.totalMs);
      const first = recent.flatMap(s => s.firstTokenMs === undefined ? [] : [s.firstTokenMs]);
      console.info('[NEXORA tutor performance]', {
        requestId, intent, outcome, stages, samples: recent.length,
        total: { p50: percentile(totals, .5), p95: percentile(totals, .95), p99: percentile(totals, .99) },
        firstToken: { p50: percentile(first, .5), p95: percentile(first, .95), p99: percentile(first, .99) }
      });
    }
  };
}
