export type QualitySignal = 'MODEL_REASONING' | 'DOCUMENT_PARSING' | 'OCR' | 'RETRIEVAL' | 'RERANKING' | 'MEMORY' | 'PROMPT' | 'PROVIDER' | 'API' | 'DATABASE' | 'FRONTEND';

const SIGNAL_BY_EVENT: Record<string, QualitySignal> = {
  answer_feedback_unhelpful: 'MODEL_REASONING', extraction_partial: 'DOCUMENT_PARSING', ocr_low_confidence: 'OCR',
  retrieval_no_results: 'RETRIEVAL', citation_invalid: 'RERANKING', memory_correction: 'MEMORY',
  answer_needs_detail: 'PROMPT', provider_error: 'PROVIDER', api_error: 'API', persistence_error: 'DATABASE',
  render_error: 'FRONTEND'
};

/** Converts aggregate counters to candidates without retaining student content. */
export function buildImprovementCandidates(counts: Record<string, number>, minimumSignals = 3) {
  return Object.entries(counts).flatMap(([eventType, count]) => {
    const category = SIGNAL_BY_EVENT[eventType];
    if (!category || !Number.isInteger(count) || count < minimumSignals) return [];
    return [{ category, signal: eventType, count, status: 'needs_benchmark' as const }];
  });
}

/** A candidate passes only when every benchmark stays within the allowed regression. */
export function evaluateImprovementCandidate(input: {
  baseline: Record<string, number>;
  candidate: Record<string, number>;
  directions?: Record<string, 'higher' | 'lower'>;
  minimumImprovement?: number;
  maximumRegression?: number;
}) {
  const minimumImprovement = input.minimumImprovement ?? 0.02;
  const maximumRegression = input.maximumRegression ?? 0.01;
  const metrics = Object.keys(input.baseline);
  if (!metrics.length || metrics.some((key) => !Number.isFinite(input.baseline[key]) || !Number.isFinite(input.candidate[key]))) {
    return { eligible: false, reason: 'Benchmarks are incomplete or non-finite.' };
  }
  const deltas = Object.fromEntries(metrics.map((key) => [key,
    (input.directions?.[key] === 'lower' ? input.baseline[key] - input.candidate[key] : input.candidate[key] - input.baseline[key])
  ]));
  if (metrics.some((key) => deltas[key] < -maximumRegression)) return { eligible: false, reason: 'A benchmark regressed beyond the allowed limit.', deltas };
  if (!metrics.some((key) => deltas[key] >= minimumImprovement)) return { eligible: false, reason: 'No benchmark improved by the required margin.', deltas };
  return { eligible: true, reason: 'Evaluation passed; promotion still requires an authorized release.', deltas };
}
