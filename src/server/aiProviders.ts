import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import { visibleAssistantText } from '../services/aiStream';
import { classifyProviderFailure, logProviderFailure, openRouterReason, providerRequestContext, type ProviderFailure, type RequestKind } from './providerDiagnostics';
import { retryAfterMilliseconds, verifiedOpenRouterVisionModels } from './visionCapabilities';
import { setTimeout as delay } from 'node:timers/promises';

export type ProviderId = 'openrouter' | 'gemini' | 'openai' | 'groq';

export interface UnifiedChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
        | { type: 'file'; file: { filename: string; file_data: string } }
      >;
}

export interface ProviderUsageRecord {
  provider: ProviderId;
  model: string;
  requests: number;
  successes: number;
  failures: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  lastError?: string;
  lastUsedAt?: string;
  cooldownUntil?: number;
}

export interface ChatCompletionOptions {
  messages: UnifiedChatMessage[];
  maxTokens?: number;
  temperature?: number;
  jsonObject?: boolean;
  preferredProvider?: ProviderId;
  /** Restrict routing for formats only a provider family can handle, such as audio input. */
  allowedProviders?: ProviderId[];
  visionRequired?: boolean;
  reasoningEffort?: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Verified local extraction, shown only when semantic providers fail before streaming. */
  localFallbackText?: string | null;
  /** Optional text-only explanation of extracted visual evidence after vision fails. */
  visualTextTutorMessages?: UnifiedChatMessage[];
}

export interface ChatCompletionResult {
  text: string;
  provider: ProviderId;
  model: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
}

const DEFAULT_TIMEOUT_MS = Math.max(20_000, Number(process.env.AI_REQUEST_TIMEOUT_MS) || 120_000);
// Explicit image-input capabilities for the bundled OpenRouter defaults.
// Additional models can be declared by the operator via OPENROUTER_VISION_MODELS.
const OPENROUTER_IMAGE_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free'
];
const REASONING_MODEL_PATTERN = /(reasoning|nemotron-3|deepseek-r1|qwq|o1|o3|o4)/i;
const VALID_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-pro-latest'
]);

function envConfig() {
  const openrouterKey = process.env.OPENROUTER_API_KEY || '';
  const openrouterBase = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const openrouterPrimary = process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-super-vl:free';
  const fallbackList = (
    process.env.OPENROUTER_FALLBACK_MODELS ||
    process.env.OPENROUTER_FALLBACK_MODEL ||
    'google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free,openrouter/free'
  )
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  // Keep the explicit routes bounded. The free router is tried separately.
  const openrouterModels = Array.from(new Set([openrouterPrimary, ...fallbackList])).slice(0, 3);
  if (process.env.OPENROUTER_FREE_ROUTER_FALLBACK !== 'false' && !openrouterModels.includes('openrouter/free')) {
    openrouterModels.push('openrouter/free');
  }
  const declaredVisionModels = (process.env.OPENROUTER_VISION_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
  const openrouterVisionModels = [...new Set([
    process.env.OPENROUTER_VISION_MODEL || openrouterPrimary,
    ...(declaredVisionModels.length ? declaredVisionModels : openrouterModels.filter(m => OPENROUTER_IMAGE_MODELS.includes(m)))
  ])].filter(m => m !== 'openrouter/free');

  const geminiEnabled = process.env.GEMINI_ENABLED === 'true';
  const geminiKey = geminiEnabled ? process.env.GEMINI_API_KEY || '' : '';
  const rawGeminiModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const geminiModel = VALID_GEMINI_MODELS.has(rawGeminiModel) ? rawGeminiModel : 'gemini-2.5-flash';
  const geminiComplexModel = process.env.GEMINI_PRO_MODEL || 'gemini-2.5-pro';

  const openaiKey = process.env.OPENAI_API_KEY || '';
  const openaiModel = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
  const requestedOpenaiVisionModel = process.env.OPENAI_VISION_MODEL || 'gpt-4.1-mini';
  // Additional OpenAI models require capability verification before being admitted.
  const openaiVisionModel = requestedOpenaiVisionModel === 'gpt-4.1-mini' ? requestedOpenaiVisionModel : '';

  const groqKey = process.env.GROQ_API_KEY || '';
  const groqModel = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

  return {
    openrouterKey,
    openrouterBase,
    openrouterPrimary,
    openrouterModels,
    openrouterVisionModels,
    geminiEnabled,
    geminiKey,
    geminiModel,
    geminiComplexModel,
    openaiKey,
    openaiModel,
    openaiVisionModel,
    groqKey,
    groqModel
  };
}

let cachedGeminiKey = '';
let cachedGeminiClient: GoogleGenAI | null = null;
function getGeminiClient(apiKey: string): GoogleGenAI | null {
  if (!apiKey) return null;
  if (cachedGeminiClient && cachedGeminiKey === apiKey) return cachedGeminiClient;
  cachedGeminiKey = apiKey;
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });
  return cachedGeminiClient;
}

const providerTelemetry = new Map<ProviderId, ProviderUsageRecord>();
const providerCooldowns = new Map<ProviderId, number>();
const providerLatencyMs = new Map<ProviderId, number>();
const routerCooldowns = new Map<string, { until: number; failure: ProviderFailure }>();
let freeRouterCooldownUntil = 0;
let freeRouterFailure: ProviderFailure | undefined;

function routerFailure(status: number, payload: any, retryAfter: string | null, model: string, headers?: Headers): ProviderFailure {
  const error = payload?.error || {};
  const detail = typeof error.metadata?.raw === 'string' ? error.message + ' ' + error.metadata.raw : error.message || '';
  const failure = classifyProviderFailure(detail, status);
  failure.reason = openRouterReason(status, payload);
  const retryAfterMs = retryAfterMilliseconds(retryAfter);
  const upstreamProvider = error.metadata?.provider_name;
  if (retryAfterMs !== undefined) failure.retryAfterMs = retryAfterMs;
  if (typeof upstreamProvider === 'string') failure.upstreamProvider = upstreamProvider;
  if (status === 429 || failure.category === 'quota') {
    const cooldown = retryAfterMs ?? (failure.category === 'quota' ? 300_000 : 45_000);
    routerCooldowns.set(model, { until: Date.now() + Math.max(1000, cooldown), failure });
    // Only share a cooldown when OpenRouter explicitly identifies a platform free-model limit.
    if ((model.endsWith(':free') || model === 'openrouter/free') && /free-models-per-(day|minute)/i.test(String(error.message || ''))) {
      const daily = /free-models-per-day/i.test(String(error.message));
      const reset = Number(headers?.get('x-ratelimit-reset'));
      const nextDay = new Date(); nextDay.setUTCHours(24, 0, 0, 0);
      freeRouterCooldownUntil = Math.max(freeRouterCooldownUntil,
        reset > Date.now() ? reset : daily ? nextDay.getTime() : Date.now() + 60_000);
      freeRouterFailure = failure;
    }
  }
  return failure;
}

function recordProviderLatency(provider: ProviderId, elapsedMs: number) {
  const previous = providerLatencyMs.get(provider);
  providerLatencyMs.set(provider, previous === undefined ? elapsedMs : Math.round(previous * 0.75 + elapsedMs * 0.25));
}

function getTelemetry(provider: ProviderId, model: string): ProviderUsageRecord {
  const existing = providerTelemetry.get(provider);
  if (existing) {
    existing.model = model;
    return existing;
  }
  const created: ProviderUsageRecord = {
    provider,
    model,
    requests: 0,
    successes: 0,
    failures: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: 0
  };
  providerTelemetry.set(provider, created);
  return created;
}

function estimateCostUsd(provider: ProviderId, model: string, promptTokens: number, completionTokens: number): number {
  if (provider === 'openrouter' && model.includes(':free')) return 0;
  if (provider === 'groq') return 0;
  if (provider === 'openai') {
    const isMini = /mini|nano/i.test(model);
    const inRate = isMini ? 0.0000004 : 0.000002;
    const outRate = isMini ? 0.0000016 : 0.000008;
    return Number((promptTokens * inRate + completionTokens * outRate).toFixed(6));
  }
  if (provider === 'gemini') {
    const isPro = /pro/i.test(model);
    const inRate = isPro ? 0.00000125 : 0.00000015;
    const outRate = isPro ? 0.00001 : 0.0000006;
    return Number((promptTokens * inRate + completionTokens * outRate).toFixed(6));
  }
  return 0;
}

function recordSuccess(provider: ProviderId, model: string, promptTokens = 0, completionTokens = 0) {
  const rec = getTelemetry(provider, model);
  rec.requests += 1;
  rec.successes += 1;
  rec.promptTokens += promptTokens;
  rec.completionTokens += completionTokens;
  rec.totalTokens += promptTokens + completionTokens;
  rec.estimatedCostUsd = Number((rec.estimatedCostUsd + estimateCostUsd(provider, model, promptTokens, completionTokens)).toFixed(6));
  rec.lastUsedAt = new Date().toISOString();
  rec.lastError = undefined;
}

function recordFailure(provider: ProviderId, model: string, message: string) {
  const rec = getTelemetry(provider, model);
  rec.requests += 1;
  rec.failures += 1;
  rec.lastUsedAt = new Date().toISOString();
  rec.lastError = classifyProviderFailure(message).category;
}

class ProviderAttemptError extends Error {
  constructor(readonly failure: ProviderFailure) { super(failure.category); }
}

const ATTEMPT_TIMEOUT_MS = Math.max(1000, Math.min(60_000, Number(process.env.AI_PROVIDER_ATTEMPT_TIMEOUT_MS) || 25_000));
function modelFor(provider: ProviderId, vision: boolean): string {
  const cfg = envConfig();
  return provider === 'openrouter' ? (vision ? cfg.openrouterVisionModels[0] : cfg.openrouterPrimary) || 'unconfigured'
    : provider === 'openai' ? (vision ? cfg.openaiVisionModel : cfg.openaiModel)
    : provider === 'gemini' ? cfg.geminiModel : cfg.groqModel;
}
async function attemptProvider<T>(provider: ProviderId, model: string, kind: RequestKind, attempt: number,
  parent: AbortSignal | undefined, run: (signal: AbortSignal, started: () => void) => Promise<T>, canRetry = () => true): Promise<T> {
  const started = Date.now();
  const { signal, cleanup, clearDeadline } = combineSignals(ATTEMPT_TIMEOUT_MS, parent);
  try {
    const modelCooldown = routerCooldowns.get(model);
    const sharedCooldown = (model.endsWith(':free') || model === 'openrouter/free') && freeRouterCooldownUntil > Date.now();
    if (provider === 'openrouter' && ((modelCooldown?.until || 0) > Date.now() || sharedCooldown)) {
      const previous = sharedCooldown ? freeRouterFailure : modelCooldown?.failure;
      throw new ProviderAttemptError(previous ? { ...previous, cached: true } : { category: 'cooldown' });
    }
    try { return await run(signal, clearDeadline); }
    catch (error) {
      const failure = error instanceof ProviderAttemptError ? error.failure : undefined;
      // Retry one transient overload before any output. Long retry windows move to the next route.
      if (provider !== 'openrouter' || kind !== 'vision' || failure?.status !== 503 ||
          failure.category === 'quota' || (failure.retryAfterMs ?? 0) > 2000 || signal.aborted || !canRetry()) throw error;
      logProviderFailure({ provider, model, requestType: kind, attempt, timeoutMs: ATTEMPT_TIMEOUT_MS,
        elapsedMs: Date.now() - started, failure });
      await delay(Math.max(failure.retryAfterMs || 0, 400 + Math.floor(Math.random() * 300)), undefined, { signal });
      return await run(signal, clearDeadline);
    }
  } catch (error: unknown) {
    const failure = signal.aborted && !parent?.aborted ? { category: 'timeout' as const } : error instanceof ProviderAttemptError ? error.failure : classifyProviderFailure(error);
    logProviderFailure({ provider, model, requestType: kind, attempt, timeoutMs: ATTEMPT_TIMEOUT_MS, elapsedMs: Date.now() - started, failure });
    throw new ProviderAttemptError(failure);
  } finally { cleanup(); }
}

export function isProviderAvailable(provider: ProviderId): boolean {
  const until = providerCooldowns.get(provider) || 0;
  if (until <= Date.now()) {
    providerCooldowns.delete(provider);
    return true;
  }
  return false;
}

function noteRateLimit(provider: ProviderId, status: number, retryAfterHeader?: string | null) {
  if (status !== 429) return;
  const retryAfter = Number(retryAfterHeader);
  const cooldownMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 120_000) : 45_000;
  const until = Date.now() + cooldownMs;
  providerCooldowns.set(provider, until);
  const rec = providerTelemetry.get(provider);
  if (rec) rec.cooldownUntil = until;
}

export function messagesContainImages(messages: UnifiedChatMessage[]): boolean {
  return messages.some(
    (m) =>
      Array.isArray(m.content) &&
      m.content.some((part) => part?.type === 'image_url' || part?.type === 'file')
  );
}

export function geminiPartsFromContent(content: UnifiedChatMessage['content']): any[] {
  if (typeof content === 'string') return [{ text: content }];
  if (!Array.isArray(content)) return [];
  return content.flatMap((part): any[] => {
    if (part?.type === 'text' && typeof part.text === 'string') return [{ text: part.text }];
    if (part?.type === 'image_url' && typeof part.image_url?.url === 'string') {
      const match = part.image_url.url.match(/^data:([^;]+);base64,([\s\S]+)$/);
      if (match) return [{ inlineData: { mimeType: match[1], data: match[2] } }];
    }
    if (part?.type === 'file' && typeof part.file?.file_data === 'string') {
      const match = part.file.file_data.match(/^data:([^;]+);base64,([\s\S]+)$/);
      if (match) return [{ inlineData: { mimeType: match[1], data: match[2] } }];
    }
    return [];
  });
}

function flattenMessagesToPlainText(messages: UnifiedChatMessage[]): UnifiedChatMessage[] {
  return messages.map((m) => {
    if (typeof m.content === 'string') return m;
    const text = m.content
      .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
      .map((part) => part.text)
      .join('\n\n');
    return { role: m.role, content: text };
  });
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void; clearDeadline: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('AI request timed out')), timeoutMs);
  const onAbort = () => controller.abort(externalSignal?.reason || new Error('Request aborted'));
  if (externalSignal) {
    if (externalSignal.aborted) onAbort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    clearDeadline: () => clearTimeout(timer),
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  };
}

function isRetryableStatus(status: number): boolean {
  return [408, 429, 500, 502, 503, 504].includes(status);
}

async function fetchWithRetry(url: string, init: RequestInit, retries = 1): Promise<globalThis.Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, init);
      if (response.ok || !isRetryableStatus(response.status) || attempt === retries || init.signal?.aborted) {
        return response;
      }
      if (response.status === 429) return response; // Failover to next provider immediately instead of stalling
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    } catch (err) {
      lastError = err;
      if (init.signal?.aborted || attempt === retries) throw err;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Provider request failed');
}

export function openRouterBody(opts: ChatCompletionOptions, models: string[], stream: boolean) {
  const shortResponse = !opts.visionRequired && !messagesContainImages(opts.messages) &&
    typeof opts.maxTokens === 'number' && opts.maxTokens > 0 && opts.maxTokens <= 512;
  const maxTokens = shortResponse ? Math.max(128, opts.maxTokens!) : Math.max(2048, opts.maxTokens ?? 8192);
  const hasReasoningModel = models.some((m) => REASONING_MODEL_PATTERN.test(m));
  const body: Record<string, unknown> = {
    ...(models.length === 1 ? { model: models[0] } : { models }),
    stream,
    messages: opts.messages,
    max_tokens: hasReasoningModel ? Math.max(maxTokens, shortResponse ? 1024 : 8192) : maxTokens,
    temperature: opts.jsonObject ? 0.1 : opts.temperature ?? 0.35
  };
  if (opts.jsonObject) body.response_format = { type: 'json_object' };
  if (opts.visionRequired || messagesContainImages(opts.messages)) body.provider = { allow_fallbacks: true };
  if (hasReasoningModel) {
    body.reasoning = { effort: opts.reasoningEffort || 'low' };
  }
  return body;
}

async function callOpenRouter(opts: ChatCompletionOptions, selectedModel?: string): Promise<ChatCompletionResult> {
  const cfg = envConfig();
  if (!cfg.openrouterKey) throw new Error('OpenRouter API key is not configured.');

  const models = selectedModel ? [selectedModel] : opts.visionRequired
    ? cfg.openrouterVisionModels
    : cfg.openrouterModels;
  if (!models.length) throw new Error('Configure OPENROUTER_VISION_MODELS with an image-capable model.');

  const { signal, cleanup } = combineSignals(opts.timeoutMs || DEFAULT_TIMEOUT_MS, opts.signal);
  try {
    const response = await fetchWithRetry(
      `${cfg.openrouterBase}/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.openrouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'NEXORA'
        },
        body: JSON.stringify(openRouterBody(opts, models, false)),
        signal
      },
      0
    );

    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      // OpenRouter models have independent limits. A single model's 429 must not block other routes.
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      recordFailure('openrouter', cfg.openrouterPrimary, detail);
      throw new ProviderAttemptError(routerFailure(response.status, payload, response.headers.get('retry-after'), models[0], response.headers));
    }

    const modelUsed = String(payload?.model || cfg.openrouterPrimary);
    const content = visibleAssistantText(payload);
    if (!content.trim()) {
      recordFailure('openrouter', modelUsed, 'Empty visible content (reasoning or model returned blank output)');
      throw new Error('OpenRouter returned empty visible text.');
    }

    const promptTokens = Number(payload?.usage?.prompt_tokens) || 0;
    const completionTokens = Number(payload?.usage?.completion_tokens) || 0;
    const totalTokens = Number(payload?.usage?.total_tokens) || promptTokens + completionTokens;
    recordSuccess('openrouter', modelUsed, promptTokens, completionTokens);
    return {
      text: content.trim(),
      provider: 'openrouter',
      model: modelUsed,
      usage: { promptTokens, completionTokens, totalTokens, estimatedCostUsd: 0 }
    };
  } finally {
    cleanup();
  }
}

async function callGemini(opts: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const cfg = envConfig();
  const client = getGeminiClient(cfg.geminiKey);
  if (!client) throw new Error('Gemini is disabled or GEMINI_API_KEY is not configured.');
  if (!isProviderAvailable('gemini')) throw new Error('Gemini is cooling down after a rate limit response.');

  const model = (opts.maxTokens || 0) >= 8192 && !opts.visionRequired && process.env.GEMINI_PREFER_PRO === 'true'
    ? cfg.geminiComplexModel
    : cfg.geminiModel;

  const systemInstruction = opts.messages
    .filter((m) => m.role === 'system')
    .map((m) => (typeof m.content === 'string' ? m.content : ''))
    .filter(Boolean)
    .join('\n\n');

  const contents = opts.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: geminiPartsFromContent(m.content)
    }))
    .filter((m) => m.parts.length > 0);

  try {
    const result = await client.models.generateContent({
      model,
      contents,
      config: {
        abortSignal: opts.signal,
        systemInstruction: systemInstruction || undefined,
        maxOutputTokens: opts.maxTokens || 8192,
        temperature: opts.jsonObject ? 0.1 : opts.temperature ?? 0.4,
        ...(opts.jsonObject ? { responseMimeType: 'application/json' } : {})
      }
    });
    const text = result.text?.trim() || '';
    if (!text) {
      recordFailure('gemini', model, 'Gemini returned empty response');
      throw new Error('Gemini returned an empty response.');
    }
    const promptTokens = Number((result as any).usageMetadata?.promptTokenCount) || 0;
    const completionTokens = Number((result as any).usageMetadata?.candidatesTokenCount) || 0;
    recordSuccess('gemini', model, promptTokens, completionTokens);
    return {
      text,
      provider: 'gemini',
      model,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        estimatedCostUsd: estimateCostUsd('gemini', model, promptTokens, completionTokens)
      }
    };
  } catch (err: any) {
    const msg = err?.message || 'Gemini request failed';
    if (/429|RESOURCE_EXHAUSTED/i.test(msg)) noteRateLimit('gemini', 429);
    recordFailure('gemini', model, msg);
    throw err;
  }
}

async function callOpenAI(opts: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const cfg = envConfig();
  if (!cfg.openaiKey) throw new Error('OpenAI API key is not configured.');
  if (!isProviderAvailable('openai')) throw new Error('OpenAI is cooling down after a rate limit response.');

  const model = opts.visionRequired ? cfg.openaiVisionModel : cfg.openaiModel;
  const { signal, cleanup } = combineSignals(opts.timeoutMs || DEFAULT_TIMEOUT_MS, opts.signal);
  try {
    const body: Record<string, unknown> = {
      model,
      messages: opts.messages,
      max_completion_tokens: opts.maxTokens || 8192,
      temperature: opts.jsonObject ? 0.1 : opts.temperature ?? 0.4,
      stream: false
    };
    if (opts.jsonObject) body.response_format = { type: 'json_object' };

    const response = await fetchWithRetry(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.openaiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal
      },
      1
    );
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      noteRateLimit('openai', response.status, response.headers.get('retry-after'));
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      recordFailure('openai', model, detail);
      throw new ProviderAttemptError(classifyProviderFailure(detail, response.status));
    }
    const text = visibleAssistantText(payload);
    if (!text.trim()) {
      recordFailure('openai', model, 'OpenAI returned empty response');
      throw new Error('OpenAI returned an empty response.');
    }
    const promptTokens = Number(payload?.usage?.prompt_tokens) || 0;
    const completionTokens = Number(payload?.usage?.completion_tokens) || 0;
    const totalTokens = Number(payload?.usage?.total_tokens) || promptTokens + completionTokens;
    recordSuccess('openai', model, promptTokens, completionTokens);
    return {
      text: text.trim(),
      provider: 'openai',
      model,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: estimateCostUsd('openai', model, promptTokens, completionTokens)
      }
    };
  } finally {
    cleanup();
  }
}

async function callGroq(opts: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const cfg = envConfig();
  if (!cfg.groqKey) throw new Error('Groq API key is not configured.');
  if (!isProviderAvailable('groq')) throw new Error('Groq is cooling down after a rate limit response.');
  if (opts.visionRequired || messagesContainImages(opts.messages)) {
    throw new Error('Groq text model skipped for multimodal image request.');
  }

  const { signal, cleanup } = combineSignals(opts.timeoutMs || DEFAULT_TIMEOUT_MS, opts.signal);
  try {
    const body: Record<string, unknown> = {
      model: cfg.groqModel,
      messages: flattenMessagesToPlainText(opts.messages),
      max_tokens: Math.min(opts.maxTokens || 8192, 8192),
      temperature: opts.jsonObject ? 0.1 : opts.temperature ?? 0.4,
      stream: false
    };
    if (opts.jsonObject) body.response_format = { type: 'json_object' };

    const response = await fetchWithRetry(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.groqKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal
      },
      1
    );
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      noteRateLimit('groq', response.status, response.headers.get('retry-after'));
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      recordFailure('groq', cfg.groqModel, detail);
      throw new ProviderAttemptError(classifyProviderFailure(detail, response.status));
    }
    const text = visibleAssistantText(payload);
    if (!text.trim()) {
      recordFailure('groq', cfg.groqModel, 'Groq returned empty response');
      throw new Error('Groq returned an empty response.');
    }
    const promptTokens = Number(payload?.usage?.prompt_tokens) || 0;
    const completionTokens = Number(payload?.usage?.completion_tokens) || 0;
    recordSuccess('groq', cfg.groqModel, promptTokens, completionTokens);
    return {
      text: text.trim(),
      provider: 'groq',
      model: cfg.groqModel,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        estimatedCostUsd: 0
      }
    };
  } finally {
    cleanup();
  }
}

function providerOrder(preferred?: ProviderId, visionRequired = false): ProviderId[] {
  const cfg = envConfig();
  const base: ProviderId[] = [];
  if (cfg.openrouterKey && (!visionRequired || cfg.openrouterVisionModels.length || cfg.openrouterModels.includes('openrouter/free'))) base.push('openrouter');
  if (cfg.groqKey && !visionRequired) base.push('groq');
  if (cfg.openaiKey && (!visionRequired || cfg.openaiVisionModel)) base.push('openai');
  if (cfg.geminiKey) base.push('gemini');
  return preferred && base.includes(preferred) ? [preferred, ...base.filter((p) => p !== preferred)] : base;
}

async function resolveVisionModels(signal?: AbortSignal): Promise<string[]> {
  const cfg = envConfig();
  if (!cfg.openrouterKey) return [];
  try {
    const models = await verifiedOpenRouterVisionModels(cfg.openrouterBase, cfg.openrouterVisionModels, signal);
    // OpenRouter's free router selects a model compatible with the input modalities.
    return cfg.openrouterModels.includes('openrouter/free') ? [...models, 'openrouter/free'] : models;
  } catch (error) {
    logProviderFailure({ provider: 'openrouter', model: 'catalog', requestType: 'vision', attempt: 0,
      timeoutMs: 5000, elapsedMs: 0, failure: classifyProviderFailure(error) });
    return cfg.openrouterModels.includes('openrouter/free') ? ['openrouter/free'] : [];
  }
}

export async function generateUnifiedChat(opts: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const visionRequired = Boolean(opts.visionRequired || messagesContainImages(opts.messages));
  const order = providerOrder(opts.preferredProvider, visionRequired).filter((provider) => !opts.allowedProviders || opts.allowedProviders.includes(provider));
  if (!order.length) {
    throw new Error(visionRequired ? 'Configure an image-capable OpenRouter model with OPENROUTER_VISION_MODELS, or enable a Gemini/OpenAI provider.' : 'No AI provider is configured on the server.');
  }
  const overall = combineSignals(opts.timeoutMs || DEFAULT_TIMEOUT_MS, opts.signal);
  const routerModels = visionRequired ? await resolveVisionModels(overall.signal) : envConfig().openrouterModels;
  const attempts = order.flatMap<{ provider: ProviderId; model: string }>(provider => provider === 'openrouter'
    ? routerModels.map(model => ({ provider, model })) : [{ provider, model: modelFor(provider, visionRequired) }]);
  let attempt = 0;
  let lastFailure: ProviderFailure = { category: 'upstream' };
  try {
    for (const { provider, model } of attempts) {
      if (overall.signal.aborted) break;
      const startedAt = Date.now();
      attempt++;
      try {
        const result = await attemptProvider(provider, model, visionRequired ? 'vision' : 'text', attempt, overall.signal, async (signal) => {
          if (!isProviderAvailable(provider)) throw new ProviderAttemptError({ category: 'cooldown' });
          const options = { ...opts, visionRequired, signal };
          if (provider === 'openrouter') return callOpenRouter(options, model);
          if (provider === 'gemini') return callGemini(options);
          if (provider === 'openai') return callOpenAI(options);
          return callGroq(options);
        });
        recordProviderLatency(provider, Date.now() - startedAt);
        return result;
      } catch (error) {
        lastFailure = error instanceof ProviderAttemptError ? error.failure : classifyProviderFailure(error);
        recordProviderLatency(provider, Date.now() - startedAt);
      }
    }
    logProviderFailure({ provider: 'orchestrator', model: 'none', requestType: visionRequired ? 'vision' : 'text', attempt, timeoutMs: opts.timeoutMs || DEFAULT_TIMEOUT_MS, elapsedMs: 0, failure: overall.signal.aborted ? { category: 'timeout' } : lastFailure, final: true });
    throw new Error('AI providers are temporarily unavailable. Please retry shortly.');
  } finally { overall.cleanup(); }
}

export async function generateUnifiedText(prompt: string, options: { systemPrompt?: string; jsonObject?: boolean; maxTokens?: number; preferredProvider?: ProviderId; reasoningEffort?: 'low' | 'medium' | 'high' } = {}): Promise<ChatCompletionResult> {
  return generateUnifiedChat({
    messages: [
      {
        role: 'system',
        content:
          options.systemPrompt ||
          'You are NEXORA, a rigorous academic study assistant. Follow the requested format accurately and ground all answers in the supplied study material.'
      },
      { role: 'user', content: prompt }
    ],
    jsonObject: options.jsonObject,
    maxTokens: options.maxTokens ?? 8192,
    preferredProvider: options.preferredProvider,
    reasoningEffort: options.reasoningEffort ?? 'low'
  });
}

function openSseHeaders(res: Response) {
  if (res.headersSent) return;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keepalive\n\n');
  }, 15000);
  heartbeat.unref();
  const stopHeartbeat = () => clearInterval(heartbeat);
  res.once('close', stopHeartbeat);
  res.once('finish', stopHeartbeat);
}

/** Keep image requests alive while local extraction runs, before model output exists. */
export function beginVisualStream(res: Response) {
  res.locals.visualStream = true;
  res.locals.visualOutputStarted = false;
  openSseHeaders(res);
  res.write(': processing image\n\n');
}

function canStartVisualOutput(res: Response) {
  return !res.headersSent || Boolean(res.locals?.visualStream && !res.locals.visualOutputStarted);
}

function writeSseDelta(res: Response, model: string, delta: string) {
  if (res.locals?.visualStream) res.locals.visualOutputStarted = true;
  res.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { content: delta }, finish_reason: null }] })}\n\n`);
}

function finishSse(res: Response, model: string) {
  res.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

export function sendLocalVisualResponse(res: Response, text: string, model = 'local-visual-extraction') {
  if (res.destroyed || res.writableEnded || !canStartVisualOutput(res)) return;
  openSseHeaders(res);
  writeSseDelta(res, model, text);
  finishSse(res, model);
}

/** Preserve retrieved evidence when every semantic provider is unavailable. */
export function localDocumentFallback(messages: UnifiedChatMessage[]): string | null {
  const last = messages.at(-1);
  if (last?.role !== 'user') return null;
  const text = typeof last.content === 'string' ? last.content : last.content
    .filter(part => part.type === 'text').map(part => part.text).join('\n');
  const marker = '--- RETRIEVED UPLOADED DOCUMENT PASSAGES ---';
  const start = text.indexOf(marker);
  if (start < 0) return null;
  const passages = text.slice(start + marker.length).split('\n\nAllowed source labels (cite these exact labels):')[0].trim();
  if (!passages) return null;
  return 'The AI explanation service is temporarily unavailable. These passages were retrieved from your document and may help answer your question. I cannot verify a complete answer right now.\n\n' +
    passages.slice(0, 4000) + (passages.length > 4000 ? '\n\n[Passages shortened.]' : '');
}

async function streamOpenAiCompatibleSse(
  url: string, headers: Record<string, string>, body: Record<string, unknown>,
  provider: ProviderId, model: string, res: Response, signal: AbortSignal, started?: () => void
): Promise<boolean> {
  const upstream = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!upstream.ok) {
    const payload: any = await upstream.json().catch(() => ({}));
    if (provider !== 'openrouter') noteRateLimit(provider, upstream.status, upstream.headers.get('retry-after'));
    throw new ProviderAttemptError(provider === 'openrouter'
      ? routerFailure(upstream.status, payload, upstream.headers.get('retry-after'), model, upstream.headers)
      : classifyProviderFailure(payload.error?.message || '', upstream.status));
  }
  if (!upstream.body) throw new ProviderAttemptError({ category: 'empty_response' });
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let pending = '', visible = false, finished = false, activeModel = model;
  const consume = (line: string) => {
    if (!line.startsWith('data:')) return;
    const raw = line.slice(5).trim();
    if (!raw) return;
    if (raw === '[DONE]') { finished = true; return; }
    let payload: any;
    try { payload = JSON.parse(raw); } catch { throw new ProviderAttemptError({ category: 'stream_error' }); }
    if (payload.error) {
      const status = Number(payload.error.code || payload.error.status);
      if (status === 429 && provider !== 'openrouter') noteRateLimit(provider, status);
      throw new ProviderAttemptError(provider === 'openrouter' && status
        ? routerFailure(status, payload, null, model)
        : classifyProviderFailure(payload.error.message || '', status || undefined));
    }
    if (typeof payload.model === 'string') activeModel = payload.model;
    if (payload.choices?.[0]?.finish_reason === 'length') throw new ProviderAttemptError({ category: 'stream_error' });
    if (payload.choices?.[0]?.finish_reason) finished = true;
    const delta = visibleAssistantText(payload);
    if (delta) {
      started?.();
      if (!res.headersSent) openSseHeaders(res);
      visible = true;
      writeSseDelta(res, activeModel, delta);
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) consume(line.trim());
    }
    pending += decoder.decode();
    if (pending.trim()) consume(pending.trim());
    if (!visible) throw new ProviderAttemptError({ category: 'empty_response' });
    if (!finished) throw new ProviderAttemptError({ category: 'stream_error' });
    recordSuccess(provider, activeModel);
    if (!res.destroyed) finishSse(res, activeModel);
    return true;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function streamGemini(opts: ChatCompletionOptions, res: Response, signal: AbortSignal, started?: () => void) {
  const cfg = envConfig();
  const client = getGeminiClient(cfg.geminiKey);
  if (!client) throw new ProviderAttemptError({ category: 'authentication' });
  const systemInstruction = opts.messages.filter(m => m.role === 'system')
    .map(m => typeof m.content === 'string' ? m.content : '').filter(Boolean).join('\n\n');
  const contents = opts.messages.filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: geminiPartsFromContent(m.content) }))
    .filter(m => m.parts.length);
  const stream = await client.models.generateContentStream({
    model: cfg.geminiModel, contents,
    config: { abortSignal: signal, systemInstruction: systemInstruction || undefined, maxOutputTokens: opts.maxTokens || 8192, temperature: opts.temperature ?? 0.5 }
  });
  let visible = false;
  for await (const chunk of stream) {
    if (signal.aborted || res.destroyed) throw new ProviderAttemptError({ category: 'timeout' });
    if (chunk.text) {
      started?.();
      if (!res.headersSent) openSseHeaders(res);
      visible = true;
      writeSseDelta(res, cfg.geminiModel, chunk.text);
    }
  }
  if (!visible) throw new ProviderAttemptError({ category: 'empty_response' });
  recordSuccess('gemini', cfg.geminiModel);
  if (!res.destroyed) finishSse(res, cfg.geminiModel);
}

export async function streamUnifiedChatToExpress(opts: ChatCompletionOptions, res: Response): Promise<void> {
  const cfg = envConfig();
  const vision = Boolean(opts.visionRequired || messagesContainImages(opts.messages));
  const order = providerOrder(opts.preferredProvider, vision).filter(p => !opts.allowedProviders || opts.allowedProviders.includes(p));
  if (!order.length) {
    if (vision && opts.visualTextTutorMessages?.length) {
      return streamUnifiedChatToExpress({ ...opts, messages: opts.visualTextTutorMessages,
        visionRequired: false, visualTextTutorMessages: undefined, timeoutMs: 15000 }, res);
    }
    if (opts.localFallbackText) { sendLocalVisualResponse(res, opts.localFallbackText); return; }
    const documentFallback = !vision && localDocumentFallback(opts.messages);
    if (documentFallback) { sendLocalVisualResponse(res, documentFallback, 'local-document-extraction'); return; }
    res.status(503).json({ error: vision ? 'Configure an image-capable provider on the server.' : 'No AI provider is configured on the server.' });
    return;
  }
  const client = new AbortController();
  const onClose = () => { if (!res.writableEnded) client.abort(); };
  res.once('close', onClose);
  const overall = combineSignals(opts.timeoutMs || DEFAULT_TIMEOUT_MS, opts.signal ? AbortSignal.any([opts.signal, client.signal]) : client.signal);
  const routerModels = vision ? await resolveVisionModels(overall.signal) : cfg.openrouterModels;
  const attempts: Array<{ provider: ProviderId; model: string }> = order.map(provider => ({
    provider, model: provider === 'openrouter' ? routerModels[0] || 'unconfigured' : modelFor(provider, vision)
  }));
  if (order.includes('openrouter')) {
    if (vision && !routerModels.length) attempts.splice(attempts.findIndex(a => a.provider === 'openrouter'), 1);
    for (const model of routerModels.slice(1)) attempts.push({ provider: 'openrouter', model });
  }
  const available = new Set(order.filter(isProviderAvailable));
  const started = Date.now();
  let number = 0;
  let lastFailure: ProviderFailure = { category: 'upstream' };
  try {
    for (const { provider, model } of attempts) {
      if (overall.signal.aborted || res.destroyed) break;
      if (!available.has(provider)) continue;
      number++;
      try {
        await attemptProvider(provider, model, vision ? 'vision' : 'text', number, overall.signal, async (signal, onStarted) => {
          if (provider !== 'openrouter' && !isProviderAvailable(provider)) throw new ProviderAttemptError({ category: 'cooldown' });
          if (provider === 'gemini') return streamGemini(opts, res, signal, onStarted);
          if (provider === 'openrouter') {
            await streamOpenAiCompatibleSse(cfg.openrouterBase + '/chat/completions', {
              Authorization: 'Bearer ' + cfg.openrouterKey, 'Content-Type': 'application/json',
              'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000', 'X-Title': 'NEXORA'
            }, openRouterBody(opts, [model], true), provider, model, res, signal, onStarted);
          } else if (provider === 'openai') {
            await streamOpenAiCompatibleSse('https://api.openai.com/v1/chat/completions', {
              Authorization: 'Bearer ' + cfg.openaiKey, 'Content-Type': 'application/json'
            }, { model, messages: opts.messages, max_completion_tokens: opts.maxTokens || 8192,
              temperature: opts.temperature ?? 0.5, stream: true, stream_options: { include_usage: true } }, provider, model, res, signal, onStarted);
          } else {
            await streamOpenAiCompatibleSse('https://api.groq.com/openai/v1/chat/completions', {
              Authorization: 'Bearer ' + cfg.groqKey, 'Content-Type': 'application/json'
            }, { model, messages: flattenMessagesToPlainText(opts.messages), max_tokens: Math.min(opts.maxTokens || 8192, 8192),
              temperature: opts.temperature ?? 0.5, stream: true }, provider, model, res, signal, onStarted);
          }
        }, () => canStartVisualOutput(res) && !res.destroyed);
        return;
      } catch (error) {
        lastFailure = error instanceof ProviderAttemptError ? error.failure : classifyProviderFailure(error);
        // Preserve partial output. Image requests can append clearly labeled local evidence.
        if (res.headersSent && !canStartVisualOutput(res)) {
          if (!res.destroyed) {
            if (vision && opts.localFallbackText) {
              writeSseDelta(res, 'local-visual-extraction', '\n\nThe visual model response was interrupted. Local extraction follows.\n\n' + opts.localFallbackText);
              finishSse(res, 'local-visual-extraction');
              return;
            }
            res.write('data: {"error":"The response was interrupted. Please retry."}\n\n');
            res.end();
          }
          return;
        }
      }
    }
    if (res.destroyed) return;
    logProviderFailure({ provider: 'orchestrator', model: 'none', requestType: vision ? 'vision' : 'text',
      attempt: number, timeoutMs: opts.timeoutMs || DEFAULT_TIMEOUT_MS, elapsedMs: Date.now() - started,
      failure: overall.signal.aborted ? { category: 'timeout' } : lastFailure, final: true });
    if (vision && opts.visualTextTutorMessages?.length && !opts.signal?.aborted && !res.destroyed) {
      return streamUnifiedChatToExpress({ ...opts, messages: opts.visualTextTutorMessages,
        visionRequired: false, visualTextTutorMessages: undefined, timeoutMs: 15000 }, res);
    }
    if (opts.localFallbackText && !opts.signal?.aborted && !res.destroyed) {
      sendLocalVisualResponse(res, opts.localFallbackText);
      return;
    }
    const documentFallback = !vision && localDocumentFallback(opts.messages);
    if (documentFallback && !opts.signal?.aborted && !res.destroyed) {
      sendLocalVisualResponse(res, documentFallback, 'local-document-extraction');
      return;
    }
    const reason = lastFailure.reason;
    const messages: Partial<Record<NonNullable<ProviderFailure['reason']>, string>> = {
      authentication: 'OpenRouter could not authenticate the server. The administrator needs to check its API key.',
      credits: 'OpenRouter reports insufficient credits or a spending limit. The administrator needs to check the account.',
      forbidden: 'OpenRouter declined this request. The administrator needs to check the account settings.',
      model_unavailable: 'The configured OpenRouter model is unavailable. The administrator needs to check the model configuration.',
      invalid_request: 'OpenRouter rejected the request format. The administrator needs to check the server configuration.',
      free_daily_limit: 'OpenRouter’s free-model daily limit has been reached. Please try again after the limit resets.',
      free_minute_limit: 'OpenRouter’s free-model rate limit has been reached. Please wait before retrying.',
      upstream_rate_limit: 'The OpenRouter model provider is rate-limiting requests. Please retry later.',
      rate_limit: 'OpenRouter is rate-limiting requests. Please retry later.',
      timeout: 'The OpenRouter request timed out. Please retry.',
      outage: 'OpenRouter is experiencing a service error. Please retry later.'
    };
    res.status(overall.signal.aborted ? 504 : 503).json({
      error: (reason && messages[reason]) || (vision
        ? 'Image-capable providers are temporarily unavailable. Please retry shortly.'
        : 'All configured AI providers failed to respond. Your prompt and documents were preserved; please retry shortly.'),
      ...(reason ? { code: 'openrouter_' + reason } : {}),
      requestId: providerRequestContext.getStore()?.requestId
    });
  } finally { res.off('close', onClose); overall.cleanup(); }
}

export function getAiProviderHealth() {
  const cfg = envConfig();
  const configuredProviders: ProviderId[] = [];
  if (cfg.openrouterKey) configuredProviders.push('openrouter');
  if (cfg.openaiKey) configuredProviders.push('openai');
  if (cfg.geminiKey) configuredProviders.push('gemini');
  if (cfg.groqKey) configuredProviders.push('groq');

  return {
    configuredProviders,
    visionCapable: Boolean((cfg.openrouterKey && cfg.openrouterVisionModels.length) || cfg.openaiKey || cfg.geminiKey),
    visionModels: {
      openrouter: cfg.openrouterKey ? cfg.openrouterVisionModels : [],
      openai: cfg.openaiKey ? cfg.openaiVisionModel : null,
      gemini: cfg.geminiKey ? cfg.geminiModel : null
    },
    models: {
      openrouter: cfg.openrouterModels,
      openai: cfg.openaiKey ? cfg.openaiModel : null,
      gemini: cfg.geminiKey ? cfg.geminiModel : (cfg.geminiEnabled ? 'key-missing' : 'disabled-by-env'),
      groq: cfg.groqKey ? cfg.groqModel : null
    },
    telemetry: Array.from(providerTelemetry.values()).map((rec) => ({
      ...rec,
      coolingDown: !isProviderAvailable(rec.provider),
      latencyMs: providerLatencyMs.get(rec.provider) ?? null
    })),
    latencyMsByProvider: Object.fromEntries(providerLatencyMs)
  };
}
