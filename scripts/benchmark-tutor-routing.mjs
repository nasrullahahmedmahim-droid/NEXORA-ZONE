// Local CPU benchmark only. Network, provider and browser latency are excluded.
import { performance } from 'node:perf_hooks';
import { routeTutorRequest } from '../src/services/tutorRequestRouting.ts';
import { retrieveHybridPassages } from '../src/server/ragRetrieval.ts';

function measure(name, count, fn) {
  const times = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const p = n => Number(times[Math.ceil(times.length * n) - 1].toFixed(3));
  console.log(JSON.stringify({ name, iterations: count, p50Ms: p(.5), p95Ms: p(.95), p99Ms: p(.99) }));
}
const candidates = Array.from({ length: 1000 }, (_, i) => ({
  docId: 'textbook', docTitle: 'Engineering mathematics', sourceType: 'pdf',
  pageNumber: i + 1, chunkIndex: i, citationLabel: 'Page ' + (i + 1),
  content: 'Chapter ' + i + ' Fourier series coefficient example. ' + 'Integration and trigonometric functions. '.repeat(10)
}));
measure('greeting classification with historical attachments', 10000, () =>
  routeTutorRequest({ text: 'Hello', hasPreviousDocument: true, hasPreviousImage: true }));
measure('local retrieval over 1000 synthetic chunks', 30, () =>
  retrieveHybridPassages(candidates, 'Fourier coefficient integration', { maxPassages: 12 }));
