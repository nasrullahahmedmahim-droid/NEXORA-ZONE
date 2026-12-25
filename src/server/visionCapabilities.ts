type CatalogModel = { id?: unknown; architecture?: { input_modalities?: unknown } };

/** The catalog's declared input modalities are authoritative for routing eligibility. */
export function imageInputModels(catalog: CatalogModel[], configured: string[]): string[] {
  const imageIds = new Set(catalog.filter(model =>
    Array.isArray(model.architecture?.input_modalities) && model.architecture.input_modalities.includes('image')
  ).map(model => model.id).filter((id): id is string => typeof id === 'string'));
  return [...new Set(configured)].filter(id => id !== 'openrouter/free' && imageIds.has(id));
}

let cache: { base: string; models: CatalogModel[]; expires: number } | undefined;
export async function verifiedOpenRouterVisionModels(base: string, configured: string[], signal?: AbortSignal): Promise<string[]> {
  if (cache?.base === base && cache.expires > Date.now()) return imageInputModels(cache.models, configured);
  const timeout = AbortSignal.timeout(5000);
  const response = await fetch(base + '/models', { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) throw new Error('Vision model catalog unavailable.');
  const payload = await response.json() as { data?: CatalogModel[] };
  if (!Array.isArray(payload.data)) throw new Error('Vision model catalog unavailable.');
  cache = { base, models: payload.data, expires: Date.now() + 15 * 60_000 };
  return imageInputModels(cache.models, configured);
}

export function retryAfterMilliseconds(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}
