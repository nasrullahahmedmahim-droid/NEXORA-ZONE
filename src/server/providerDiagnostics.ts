import { AsyncLocalStorage } from 'node:async_hooks';

export const providerRequestContext = new AsyncLocalStorage<{ requestId: string }>();
export type OpenRouterReason = 'authentication' | 'credits' | 'forbidden' | 'model_unavailable' |
  'invalid_request' | 'free_daily_limit' | 'free_minute_limit' | 'upstream_rate_limit' |
  'rate_limit' | 'timeout' | 'outage' | 'other';
export type FailureCategory = 'authentication' | 'rate_limit' | 'quota' | 'upstream' | 'timeout' | 'connection' | 'invalid_request' | 'empty_response' | 'stream_error' | 'cooldown' | 'unknown';
export type RequestKind = 'text' | 'vision';
export interface ProviderFailure {
  category: FailureCategory;
  status?: number;
  retryAfterMs?: number;
  upstreamProvider?: string;
  reason?: OpenRouterReason;
  cached?: boolean;
}

/** Reduce provider errors to fixed labels. Never retain or log the raw message. */
export function openRouterReason(status: number, payload: any): OpenRouterReason {
  const error = payload?.error || {};
  const message = String(error.message || '');
  if (status === 401) return 'authentication';
  if (status === 402) return 'credits';
  if (status === 403) return 'forbidden';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 404) return /model|endpoint/i.test(message) ? 'model_unavailable' : 'invalid_request';
  if (status === 429) {
    if (/free-models-per-day/i.test(message)) return 'free_daily_limit';
    if (/free-models-per-minute/i.test(message)) return 'free_minute_limit';
    if (error.metadata?.provider_code || error.metadata?.provider_name || /upstream/i.test(message)) return 'upstream_rate_limit';
    return 'rate_limit';
  }
  if (status >= 500) return 'outage';
  if (status >= 400) return 'invalid_request';
  return 'other';
}

// Only classify upstream messages. Never retain their contents.
export function classifyProviderFailure(error: unknown, status?: number, timedOut = false): ProviderFailure {
  const obj = error && typeof error === 'object' ? error as Record<string, any> : {};
  const candidate = status ?? Number(obj.status ?? obj.statusCode ?? obj.code);
  const http = Number.isInteger(candidate) && candidate >= 100 && candidate <= 599 ? candidate : undefined;
  const message = typeof error === 'string' ? error : String(obj.message || '');
  const category: FailureCategory = timedOut || /timeout|timed out|deadline|abort/i.test(message) ? 'timeout'
    : /quota|insufficient.credit|billing|resource_exhausted.*quota/i.test(message) ? 'quota'
    : http === 429 || /rate.limit|resource_exhausted/i.test(message) ? 'rate_limit'
    : http === 401 || http === 403 || /unauthenticated|invalid.api.key/i.test(message) ? 'authentication'
    : http !== undefined && http >= 500 ? 'upstream'
    : http !== undefined && http >= 400 ? 'invalid_request'
    : /fetch failed|connection|econn|network|enotfound/i.test(message) ? 'connection'
    : /empty|no visible|no text/i.test(message) ? 'empty_response'
    : 'unknown';
  return { category, ...(http ? { status: http } : {}) };
}

export function logProviderFailure(input: {
  provider: string; model: string; requestType: RequestKind; attempt: number;
  timeoutMs: number; elapsedMs: number; failure: ProviderFailure; final?: boolean;
}) {
  console.warn(JSON.stringify({
    event: 'ai_provider_failure', provider: input.provider,
    model: /^[a-zA-Z0-9_.:/-]{1,120}$/.test(input.model) ? input.model : 'configured-model',
    requestType: input.requestType, attempt: input.attempt,
    timeoutMs: input.timeoutMs, elapsedMs: input.elapsedMs,
    category: input.failure.category, status: input.failure.status ?? null,
    requestId: providerRequestContext.getStore()?.requestId ?? null,
    reason: input.failure.reason ?? null, cached: Boolean(input.failure.cached),
    retryAfterMs: input.failure.retryAfterMs ?? null,
    upstreamProvider: input.failure.upstreamProvider && /^[a-zA-Z0-9 ._-]{1,60}$/.test(input.failure.upstreamProvider) ? input.failure.upstreamProvider : null,
    final: Boolean(input.final)
  }));
}
