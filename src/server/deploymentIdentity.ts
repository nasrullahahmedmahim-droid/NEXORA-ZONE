import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface DeploymentIdentity {
  application: string;
  gitSha: string | null;
  buildTimestamp: string | null;
  applicationVersion: string;
  releaseId: string | null;
  runtimeEnvironment: string;
}

/** Read the identity embedded in the served frontend build. */
export function deploymentIdentity(): DeploymentIdentity {
  const runtimeEnvironment = process.env.NODE_ENV || 'development';
  try {
    const data = JSON.parse(readFileSync(fileURLToPath(new URL('../../dist/nexora-build.json', import.meta.url)), 'utf8'));
    if (data.application === 'NEXORA' && (data.gitSha === null || /^[a-f0-9]{40}$/i.test(data.gitSha))) {
      return { application: 'NEXORA', gitSha: data.gitSha, buildTimestamp: data.buildTimestamp || null,
        applicationVersion: String(data.applicationVersion || 'unknown'), releaseId: data.releaseId || null, runtimeEnvironment };
    }
  } catch { /* Development or a build without embedded metadata. */ }
  return { application: 'NEXORA', gitSha: null, buildTimestamp: null, releaseId: null,
    applicationVersion: 'unknown', runtimeEnvironment };
}
