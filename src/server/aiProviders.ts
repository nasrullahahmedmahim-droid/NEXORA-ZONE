import { GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import { visibleAssistantText } from '../services/aiStream';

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
const VISION_MODEL_PATTERN = /(vision|(?:^|[-/])vl(?=[:./-]|$)|gemini|gemma-4|claude|gpt-4o|gpt-4\.1|gpt-5|omni|ling-3\.2|particle-1)/i;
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
  // OpenRouter's `models` failover field accepts at most three model IDs.
  const openrouterModels = Array.from(new Set([openrouterPrimary, ...fallbackList])).slice(0, 3);
  const openrouterVisionModels = openrouterModels.filter((m) => VISION_MODEL_PATTERN.test(m));

  const geminiEnabled = process.env.GEMINI_ENABLED === 'true';
  const geminiKey = geminiEnabled ? process.env.GEMINI_API_KEY || '' : '';
  const rawGeminiModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const geminiModel = VALID_GEMINI_MODELS.has(rawGeminiModel) ? rawGeminiModel : 'gemini-2.5-flash';
  const geminiComplexModel = process.env.GEMINI_PRO_MODEL || 'gemini-2.5-pro';

  const openaiKey = process.env.OPENAI_API_KEY || '';
  const openaiModel = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
  const openaiVisionModel = process.env.OPENAI_VISION_MODEL || openaiModel;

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
  rec.lastError = message.slice(0, 300);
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

function geminiPartsFromContent(content: UnifiedChatMessage['content']): any[] {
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

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('AI request timed out')), timeoutMs);
  const onAbort = () => controller.abort(externalSignal?.reason || new Error('Request aborted'));
  if (externalSignal) {
    if (externalSignal.aborted) onAbort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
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

function openRouterBody(opts: ChatCompletionOptions, models: string[], stream: boolean) {
  const maxTokens = Math.max(2048, opts.maxTokens ?? 8192);
  const hasReasoningModel = models.some((m) => REASONING_MODEL_PATTERN.test(m));
  const body: Record<string, unknown> = {
    models,
    stream,
    messages: opts.messages,
    max_tokens: hasReasoningModel ? Math.max(maxTokens, 8192) : maxTokens,
    temperature: opts.jsonObject ? 0.1 : opts.temperature ?? 0.35
  };
  if (opts.jsonObject) body.response_format = { type: 'json_object' };
  if (hasReasoningModel || opts.reasoningEffort) {
    body.reasoning = { effort: opts.reasoningEffort || 'low' };
  }
  return body;
}

async function callOpenRouter(opts: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const cfg = envConfig();
  if (!cfg.openrouterKey) throw new Error('OpenRouter API key is not configured.');
  if (!isProviderAvailable('openrouter')) throw new Error('OpenRouter is cooling down after a rate limit response.');

  const models = opts.visionRequired
    ? (cfg.openrouterVisionModels.length ? cfg.openrouterVisionModels : cfg.openrouterModels)
    : cfg.openrouterModels;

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
      1
    );

    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      noteRateLimit('openrouter', response.status, response.headers.get('retry-after'));
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      recordFailure('openrouter', cfg.openrouterPrimary, detail);
      throw new Error(`OpenRouter: ${detail}`);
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
    throw new Error(`Gemini: ${msg}`);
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
      throw new Error(`OpenAI: ${detail}`);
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
      throw new Error(`Groq: ${detail}`);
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
  if (preferred) base.push(preferred);
  if (cfg.openrouterKey) base.push('openrouter');
  if (cfg.openaiKey) base.push('openai');
  if (cfg.geminiKey) base.push('gemini');
  if (cfg.groqKey && !visionRequired) base.push('groq');
  const unique = Array.from(new Set(base));
  const preferredIndex = preferred ? unique.indexOf(preferred) : -1;
  const pinned = preferredIndex >= 0 ? unique.splice(preferredIndex, 1) : [];
  unique.sort((a, b) => {
    const availableOrder = Number(isProviderAvailable(b)) - Number(isProviderAvailable(a));
    if (availableOrder) return availableOrder;
    return (providerLatencyMs.get(a) ?? Number.POSITIVE_INFINITY) - (providerLatencyMs.get(b) ?? Number.POSITIVE_INFINITY);
  });
  return [...pinned, ...unique];
}

export async function generateUnifiedChat(opts: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const visionRequired = Boolean(opts.visionRequired || messagesContainImages(opts.messages));
  const order = providerOrder(opts.preferredProvider, visionRequired).filter((provider) => !opts.allowedProviders || opts.allowedProviders.includes(provider));
  if (!order.length) {
    throw new Error('No AI provider is configured on the server.');
  }
  const failures: string[] = [];
  for (const provider of order) {
    if (opts.signal?.aborted) throw new Error('Request aborted');
    const startedAt = Date.now();
    try {
      let result: ChatCompletionResult;
      if (provider === 'openrouter') result = await callOpenRouter({ ...opts, visionRequired });
      else if (provider === 'gemini') result = await callGemini({ ...opts, visionRequired });
      else if (provider === 'openai') result = await callOpenAI({ ...opts, visionRequired });
      else if (provider === 'groq' && !visionRequired) result = await callGroq(opts);
      else continue;
      recordProviderLatency(provider, Date.now() - startedAt);
      return result;
    } catch (err: any) {
      recordProviderLatency(provider, Date.now() - startedAt);
      failures.push(err?.message || `${provider} failed`);
    }
  }
  throw new Error(failures.length ? `All configured AI providers failed. ${failures.join(' · ')}` : 'No suitable AI provider is available.');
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
}

function writeSseDelta(res: Response, model: string, delta: string) {
  res.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { content: delta }, finish_reason: null }] })}\n\n`);
}

function finishSse(res: Response, model: string) {
  res.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

async function streamOpenAiCompatibleSse(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  provider: ProviderId,
  defaultModel: string,
  res: Response,
  signal: AbortSignal
): Promise<{ streamed: boolean; error?: string }> {
  const upstream = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal
  });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    let detail = errText.slice(0, 400);
    try { detail = JSON.parse(errText)?.error?.message || detail; } catch {}
    noteRateLimit(provider, upstream.status, upstream.headers.get('retry-after'));
    recordFailure(provider, defaultModel, detail || `HTTP ${upstream.status}`);
    return { streamed: false, error: `${provider}: ${detail || `HTTP ${upstream.status}`}` };
  }

  const reader = upstream.body?.getReader();
  if (!reader) {
    recordFailure(provider, defaultModel, 'No response stream returned');
    return { streamed: false, error: `${provider}: empty response stream` };
  }

  const decoder = new TextDecoder();
  let pending = '';
  let visibleChars = 0;
  let activeModel = defaultModel;
  let streamError = '';

  const processPayload = (raw: string) => {
    let payload: any;
    try { payload = JSON.parse(raw); } catch { return; }
    if (payload?.error) {
      streamError = payload.error?.message || String(payload.error);
      return;
    }
    if (payload?.model) activeModel = String(payload.model);
    const delta = visibleAssistantText(payload);
    if (delta) {
      if (!res.headersSent) openSseHeaders(res);
      visibleChars += delta.length;
      writeSseDelta(res, activeModel, delta);
    }
    if (payload?.usage) {
      const pTok = Number(payload.usage.prompt_tokens) || 0;
      const cTok = Number(payload.usage.completion_tokens) || 0;
      if (pTok || cTok) {
        const rec = getTelemetry(provider, activeModel);
        rec.promptTokens += pTok;
        rec.completionTokens += cTok;
        rec.totalTokens += pTok + cTok;
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const raw = trimmed.slice(5).trim();
        if (!raw || raw === '[DONE]') continue;
        processPayload(raw);
      }
    }
    pending += decoder.decode();
    if (pending.trim().startsWith('data:')) {
      const raw = pending.trim().slice(5).trim();
      if (raw && raw !== '[DONE]') processPayload(raw);
    }
  } catch (err: any) {
    if (!signal.aborted) streamError = err?.message || 'stream interrupted';
  } finally {
    reader.releaseLock();
  }

  if (visibleChars > 0) {
    recordSuccess(provider, activeModel);
    if (!res.destroyed) finishSse(res, activeModel);
    return { streamed: true };
  }

  const errMsg = streamError || `${provider} returned no visible answer text.`;
  recordFailure(provider, activeModel, errMsg);
  return { streamed: false, error: errMsg };
}

export async function streamUnifiedChatToExpress(opts: ChatCompletionOptions, res: Response): Promise<void> {
  const cfg = envConfig();
  const visionRequired = Boolean(opts.visionRequired || messagesContainImages(opts.messages));
  const order = providerOrder(opts.preferredProvider, visionRequired);

  if (!order.length) {
    res.status(503).json({ error: 'No AI provider is configured on the server.' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('AI request timed out')), opts.timeoutMs || DEFAULT_TIMEOUT_MS);
  res.once('close', () => {
    if (!res.writableEnded) controller.abort(new Error('Client disconnected'));
  });

  const failures: string[] = [];
  try {
    for (const provider of order) {
      if (controller.signal.aborted || res.destroyed) return;
      if (!isProviderAvailable(provider)) {
        failures.push(`${provider}: cooling down after rate limit`);
        continue;
      }

      if (provider === 'openrouter' && cfg.openrouterKey) {
        const models = visionRequired
          ? (cfg.openrouterVisionModels.length ? cfg.openrouterVisionModels : cfg.openrouterModels)
          : cfg.openrouterModels;
        const result = await streamOpenAiCompatibleSse(
          `${cfg.openrouterBase}/chat/completions`,
          {
            Authorization: `Bearer ${cfg.openrouterKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
            'X-Title': 'NEXORA'
          },
          openRouterBody(opts, models, true),
          'openrouter',
          cfg.openrouterPrimary,
          res,
          controller.signal
        );
        if (result.streamed) return;
        if (res.headersSent) {
          if (!res.destroyed) res.end();
          return;
        }
        if (result.error) failures.push(result.error);
      } else if (provider === 'openai' && cfg.openaiKey) {
        const model = visionRequired ? cfg.openaiVisionModel : cfg.openaiModel;
        const result = await streamOpenAiCompatibleSse(
          'https://api.openai.com/v1/chat/completions',
          {
            Authorization: `Bearer ${cfg.openaiKey}`,
            'Content-Type': 'application/json'
          },
          {
            model,
            messages: opts.messages,
            max_completion_tokens: opts.maxTokens || 8192,
            temperature: opts.temperature ?? 0.5,
            stream: true,
            stream_options: { include_usage: true }
          },
          'openai',
          model,
          res,
          controller.signal
        );
        if (result.streamed) return;
        if (res.headersSent) {
          if (!res.destroyed) res.end();
          return;
        }
        if (result.error) failures.push(result.error);
      } else if (provider === 'gemini' && cfg.geminiKey) {
        const client = getGeminiClient(cfg.geminiKey);
        if (client) {
          try {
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
            const stream = await client.models.generateContentStream({
              model: cfg.geminiModel,
              contents,
              config: {
                systemInstruction: systemInstruction || undefined,
                maxOutputTokens: opts.maxTokens || 8192,
                temperature: opts.temperature ?? 0.5
              }
            });
            let streamedAny = false;
            for await (const chunk of stream) {
              if (controller.signal.aborted || res.destroyed) return;
              const delta = chunk.text || '';
              if (delta) {
                if (!res.headersSent) openSseHeaders(res);
                streamedAny = true;
                writeSseDelta(res, cfg.geminiModel, delta);
              }
            }
            if (streamedAny) {
              recordSuccess('gemini', cfg.geminiModel);
              finishSse(res, cfg.geminiModel);
              return;
            }
            failures.push('gemini: empty stream');
          } catch (err: any) {
            const msg = err?.message || 'stream failed';
            if (/429|RESOURCE_EXHAUSTED/i.test(msg)) noteRateLimit('gemini', 429);
            recordFailure('gemini', cfg.geminiModel, msg);
            failures.push(`gemini: ${msg}`);
            if (res.headersSent) {
              if (!res.destroyed) res.end();
              return;
            }
          }
        }
      } else if (provider === 'groq' && cfg.groqKey && !visionRequired) {
        const result = await streamOpenAiCompatibleSse(
          'https://api.groq.com/openai/v1/chat/completions',
          {
            Authorization: `Bearer ${cfg.groqKey}`,
            'Content-Type': 'application/json'
          },
          {
            model: cfg.groqModel,
            messages: flattenMessagesToPlainText(opts.messages),
            max_tokens: Math.min(opts.maxTokens || 8192, 8192),
            temperature: opts.temperature ?? 0.5,
            stream: true
          },
          'groq',
          cfg.groqModel,
          res,
          controller.signal
        );
        if (result.streamed) return;
        if (res.headersSent) {
          if (!res.destroyed) res.end();
          return;
        }
        if (result.error) failures.push(result.error);
      }
    }

    if (!res.headersSent) {
      res.status(503).json({
        error: visionRequired && cfg.groqKey && !cfg.geminiKey && !cfg.openaiKey && !cfg.openrouterKey
          ? 'Image questions require a configured vision-capable provider.'
          : 'All configured AI providers failed to respond. Your prompt and documents were preserved; please retry shortly.',
        providers: failures
      });
    }
  } catch (err: any) {
    if (controller.signal.aborted && res.destroyed) return;
    if (!res.headersSent) {
      res.status(controller.signal.aborted ? 504 : 502).json({
        error: controller.signal.aborted ? 'AI request timed out. Please retry.' : (err?.message || 'AI streaming failed'),
        providers: failures
      });
    } else if (!res.destroyed) {
      res.end();
    }
  } finally {
    clearTimeout(timeout);
  }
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
    visionCapable: Boolean(cfg.openrouterVisionModels.length || cfg.openaiKey || cfg.geminiKey),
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
