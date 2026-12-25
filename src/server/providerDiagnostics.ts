export type FailureCategory = 'authentication' | 'rate_limit' | 'quota' | 'upstream' | 'timeout' | 'connection' | 'invalid_request' | 'empty_response' | 'stream_error' | 'cooldown' | 'unknown';
export type RequestKind = 'text' | 'vision';
export interface ProviderFailure {
  category: FailureCategory;
  status?: number;
  retryAfterMs?: number;
  upstreamProvider?: string;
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
    retryAfterMs: input.failure.retryAfterMs ?? null,
    upstreamProvider: input.failure.upstreamProvider && /^[a-zA-Z0-9 ._-]{1,60}$/.test(input.failure.upstreamProvider) ? input.failure.upstreamProvider : null,
    final: Boolean(input.final)
  }));
}
