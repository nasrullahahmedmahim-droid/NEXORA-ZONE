const period = process.argv[2];
if (!['daily', 'weekly'].includes(period)) {
  console.error('Usage: node scripts/nali-quality-job.mjs <daily|weekly>');
  process.exit(2);
}

const baseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!baseUrl || !serviceKey) {
  console.error('NALI quality job requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(2);
}

const response = await fetch(`${baseUrl}/rest/v1/rpc/run_nali_quality_job`, {
  method: 'POST',
  headers: {
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    'content-type': 'application/json'
  },
  body: JSON.stringify({ p_period: period }),
  signal: AbortSignal.timeout(20_000)
});
if (!response.ok) {
  console.error(`NALI ${period} job failed with HTTP ${response.status}.`);
  process.exit(1);
}

const report = await response.json();
const { buildImprovementCandidates } = await import('../src/server/naliQuality.ts');
const candidates = buildImprovementCandidates(report.eventCounts || {});
console.log(JSON.stringify({
  period: report.period,
  windowStart: report.windowStart,
  windowEnd: report.windowEnd,
  jobResult: report.jobResult || {},
  aggregateEventTypes: Object.keys(report.eventCounts || {}).length,
  improvementCandidates: candidates
}));
