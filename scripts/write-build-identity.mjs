import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const validSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value);
let sha = process.env.RENDER_GIT_COMMIT;
if (!validSha(sha)) {
  try { sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { sha = ''; }
}
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const identity = {
  application: 'NEXORA',
  gitSha: validSha(sha) ? sha.toLowerCase() : null,
  buildTimestamp: new Date().toISOString(),
  applicationVersion: pkg.version,
  releaseId: validSha(sha) ? sha.slice(0, 12).toLowerCase() : null
};
writeFileSync(fileURLToPath(new URL('../public/nexora-build.json', import.meta.url)), JSON.stringify(identity) + '\n');
console.info('NEXORA build identity:', identity.releaseId || 'unknown');
