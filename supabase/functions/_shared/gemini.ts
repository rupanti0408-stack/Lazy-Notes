/**
 * Lazy Notes — Resilient Google Gemini API Client & Long-Video Chunk Synthesizer
 *
 * Reliability features:
 * - Configurable primary (`GEMINI_MODEL`) & fallback (`GEMINI_FALLBACK_MODEL`) models via env vars
 * - Automatic retries for transient failures (HTTP 500, 502, 503, 504, temporary 429, network/timeout)
 * - Exponential backoff (~2s, 4s, 8s) with randomized jitter & Retry-After header support
 * - Distinguishes temporary 429 rate limits from exhausted daily/project quotas
 * - Never retries permanent errors (400, 401, 403)
 * - Execution-budget guard keeps all retries within Supabase Edge Function wall-clock limits
 * - Reuses the already-extracted transcript across all retries/fallbacks (zero extra Supadata calls)
 * - Structured non-secret error logging & user-friendly error messages
 */

import type {
  ErrorCode,
  StructuredStudyNotes,
  TranscriptSegment,
  VideoMetadata
} from './types.ts';
import {
  buildChunkPrompt,
  buildSinglePassPrompt,
  buildSynthesisPrompt,
  CHUNK_SUMMARY_RESPONSE_SCHEMA,
  FINAL_NOTES_RESPONSE_SCHEMA,
  STUDY_NOTES_SYSTEM_INSTRUCTION
} from './prompts.ts';
import { chunkTranscriptSegments } from './transcript.ts';
import { validateAndGroundNotesPayload } from './validators.ts';

export class GeminiServiceError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, status = 502, retryable = false) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface GeminiModelEntry {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface GeminiModelListResponse {
  models?: GeminiModelEntry[];
}

let cachedDiscoveredModels: string[] | null = null;
const notFoundModels = new Set<string>();

async function discoverActiveFlashModels(
  apiKey: string,
  fetchImpl: typeof fetch
): Promise<string[]> {
  if (cachedDiscoveredModels && cachedDiscoveredModels.length > 0) {
    return cachedDiscoveredModels.filter((m) => !notFoundModels.has(m));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'x-goog-api-key': apiKey,
        Accept: 'application/json'
      }
    });
    if (!res.ok) return [];

    const list = (await res.json()) as GeminiModelListResponse;
    const candidates = (list.models || [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => (m.name || '').replace(/^models\//, ''))
      .filter(
        (name) =>
          /gemini/i.test(name) &&
          /flash/i.test(name) &&
          !/image|audio|tts|vision|embedding|live|robotics|computer-use|thinking/i.test(name) &&
          !notFoundModels.has(name)
      );

    const priority = (name: string): number => {
      if (name === 'gemini-flash-lite-latest') return 1;
      if (name === 'gemini-flash-latest') return 2;
      if (/flash-lite/i.test(name) && !/preview|exp/i.test(name)) return 3;
      if (!/preview|exp/i.test(name)) return 4;
      if (/flash-lite/i.test(name)) return 5;
      return 6;
    };

    candidates.sort((a, b) => {
      const diff = priority(a) - priority(b);
      if (diff !== 0) return diff;
      return b.localeCompare(a, undefined, { numeric: true });
    });

    cachedDiscoveredModels = candidates.slice(0, 8);
    return cachedDiscoveredModels.filter((m) => !notFoundModels.has(m));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

interface CallGeminiOptions {
  apiKey: string;
  primaryModel: string;
  fallbackModels: string[];
  prompt: string;
  responseSchema: Record<string, unknown>;
  attemptTimeoutMs: number;
  maxRetries: number;
  deadlineMs: number;
  maxOutputTokens?: number;
  enableModelDiscovery: boolean;
  fetchImpl: typeof fetch;
  sleepImpl: (ms: number) => Promise<void>;
  randomImpl: () => number;
}

export const DEFAULT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_SECONDARY_FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-3.6-flash'] as const;
export const OPTIONAL_QUALITY_MODEL = 'gemini-3.8-flash';
export const DEFAULT_MAX_CHARS_PER_CHUNK = 120_000;

const TRANSIENT_HTTP_STATUSES = new Set([500, 502, 503, 504]);
const BASE_BACKOFF_MS = 2000; // 2s -> 4s -> 8s
const MAX_SINGLE_SLEEP_MS = 12_000;
const MIN_ATTEMPT_BUDGET_MS = 6_000;

export const HIGH_DEMAND_USER_MESSAGE =
  'Our AI service is experiencing high demand right now. Please try again in a moment.';

function readEnv(name: string): string | undefined {
  if (typeof Deno === 'undefined') return undefined;
  const val = Deno.env.get(name);
  return val && val.trim() ? val.trim() : undefined;
}

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = readEnv(name);
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Emits structured JSON operational logs without ever exposing API keys or prompts.
 */
function logGeminiEvent(level: 'warn' | 'error' | 'info', event: string, fields: Record<string, unknown>): void {
  const entry = JSON.stringify({
    service: 'lazy-notes-gemini',
    event,
    timestamp: new Date().toISOString(),
    ...fields
  });
  if (level === 'error') {
    console.error(entry);
  } else if (level === 'warn') {
    console.warn(entry);
  } else {
    console.info(entry);
  }
}

/**
 * Parses HTTP Retry-After header (numeric seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(headerValue: string | null, nowMs = Date.now()): number | null {
  if (!headerValue || !headerValue.trim()) return null;
  const trimmed = headerValue.trim();

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number.parseFloat(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, parsedDate - nowMs);
  }

  return null;
}

/**
 * Computes exponential backoff (~2s, 4s, 8s) with randomized jitter, respecting Retry-After.
 */
export function computeBackoffDelayMs(
  retryIndex: number,
  retryAfterMs: number | null,
  randomFn: () => number = Math.random
): number {
  const expBase = BASE_BACKOFF_MS * Math.pow(2, retryIndex); // 2000, 4000, 8000
  const jitter = Math.round((randomFn() * 0.35 - 0.1) * expBase); // -10% to +25% jitter
  const computed = Math.max(500, expBase + jitter);

  if (retryAfterMs !== null && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(Math.max(retryAfterMs, 500), MAX_SINGLE_SLEEP_MS);
  }
  return Math.min(computed, MAX_SINGLE_SLEEP_MS);
}

/**
 * Distinguishes exhausted daily/project quotas (non-retryable on the same model)
 * from temporary per-minute RPM/TPM rate limits (retryable).
 */
export function isQuotaExhausted429(message?: string): boolean {
  if (!message) return false;
  return /quota exceeded|exceeded your current quota|limit:\s*0|per day|daily limit|billing|free_tier_requests/i.test(
    message
  );
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildFriendlyError(
  status: number,
  rawMessage: string | undefined,
  isQuotaExhausted: boolean
): GeminiServiceError {
  if (status === 503) {
    return new GeminiServiceError('AI_HIGH_DEMAND', HIGH_DEMAND_USER_MESSAGE, 503, true);
  }
  if (status === 429) {
    if (isQuotaExhausted) {
      return new GeminiServiceError(
        'AI_QUOTA_EXHAUSTED',
        'Our AI note generator has reached its current usage quota. Please try again later.',
        429,
        false
      );
    }
    return new GeminiServiceError(
      'AI_RATE_LIMITED',
      'Our AI provider is temporarily rate-limiting requests. Please wait a few seconds and try again.',
      429,
      true
    );
  }
  if (status === 401 || status === 403) {
    return new GeminiServiceError(
      'AI_CONFIGURATION_ERROR',
      'AI service authentication is misconfigured on the server. Please contact the administrator.',
      500,
      false
    );
  }
  if (status === 400) {
    return new GeminiServiceError(
      'AI_GENERATION_FAILED',
      'The AI service could not process this video transcript. Please try a different video.',
      502,
      false
    );
  }
  if (TRANSIENT_HTTP_STATUSES.has(status)) {
    return new GeminiServiceError(
      'AI_GENERATION_FAILED',
      'Our AI service is temporarily unavailable. Please try again in a moment.',
      502,
      true
    );
  }
  return new GeminiServiceError(
    'AI_GENERATION_FAILED',
    rawMessage
      ? 'We could not generate study notes right now. Please try again in a moment.'
      : 'We could not generate study notes right now. Please try again.',
    502,
    true
  );
}

/**
 * Executes a single Gemini generateContent request against a specific model with timeout.
 */
async function executeSingleModelAttempt(
  model: string,
  options: CallGeminiOptions,
  timeoutMs: number,
  allowThinkingConfig = true
): Promise<
  | { ok: true; parsedJson: unknown }
  | {
      ok: false;
      status: number;
      retryAfterMs: number | null;
      rawMessage?: string;
      networkError?: boolean;
      timedOut?: boolean;
      invalidJson?: boolean;
    }
> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const includeThinkingConfig = allowThinkingConfig && /gemini-2\.5/i.test(model);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await options.fetchImpl(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': options.apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: STUDY_NOTES_SYSTEM_INSTRUCTION }]
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: options.prompt }]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          topP: 0.9,
          maxOutputTokens: options.maxOutputTokens ?? 8192,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
          ...(includeThinkingConfig ? { thinkingConfig: { thinkingBudget: 0 } } : {})
        }
      })
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: 504, retryAfterMs: null, timedOut: true };
    }
    return { ok: false, status: 502, retryAfterMs: null, networkError: true };
  } finally {
    clearTimeout(timer);
  }

  let data: GeminiApiResponse | null = null;
  try {
    data = (await response.json()) as GeminiApiResponse;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const rawMessage = data?.error?.message;
    // Self-heal if a model rejects thinkingConfig with HTTP 400
    if (
      response.status === 400 &&
      includeThinkingConfig &&
      typeof rawMessage === 'string' &&
      /thinking/i.test(rawMessage)
    ) {
      return executeSingleModelAttempt(model, options, timeoutMs, false);
    }
    const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
    return {
      ok: false,
      status: response.status,
      retryAfterMs,
      rawMessage
    };
  }

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText || typeof rawText !== 'string') {
    return { ok: false, status: 502, retryAfterMs: null, invalidJson: true };
  }

  const cleanedJsonText = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return { ok: true, parsedJson: JSON.parse(cleanedJsonText) };
  } catch {
    return { ok: false, status: 502, retryAfterMs: null, invalidJson: true };
  }
}

/**
 * Calls Gemini with exponential backoff retries (2s, 4s, 8s + jitter), Retry-After
 * compliance, permanent-error fast-fail, and automatic fallback to a secondary model.
 */
async function callGeminiWithResilience(options: CallGeminiOptions): Promise<{
  parsedJson: unknown;
  modelUsed: string;
  fallbackUsed: boolean;
}> {
  const modelsToTry = [options.primaryModel];
  for (const fb of options.fallbackModels) {
    if (fb && !modelsToTry.includes(fb)) {
      modelsToTry.push(fb);
    }
  }

  let lastError: GeminiServiceError | null = null;
  let discoveryAttempted = false;

  for (let modelIdx = 0; modelIdx < modelsToTry.length; modelIdx++) {
    const model = modelsToTry[modelIdx];
    const isFallback = modelIdx > 0;
    // Primary gets maxRetries+1; Fallback 1 gets up to 2; secondary pool fallbacks get 1 fast attempt each
    const maxAttempts =
      modelIdx === 0
        ? options.maxRetries + 1
        : modelIdx === 1
          ? Math.min(2, options.maxRetries + 1)
          : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const remainingBudgetMs = options.deadlineMs - Date.now();
      if (remainingBudgetMs < MIN_ATTEMPT_BUDGET_MS) {
        logGeminiEvent('warn', 'execution_budget_exhausted', {
          model,
          attempt: attempt + 1,
          remainingBudgetMs
        });
        break;
      }

      const attemptTimeoutMs = Math.min(options.attemptTimeoutMs, remainingBudgetMs - 1000);
      const result = await executeSingleModelAttempt(model, options, attemptTimeoutMs);

      if (result.ok) {
        if (isFallback || attempt > 0) {
          logGeminiEvent('info', 'generation_recovered', {
            model,
            attempt: attempt + 1,
            fallbackUsed: isFallback
          });
        }
        return { parsedJson: result.parsedJson, modelUsed: model, fallbackUsed: isFallback };
      }

      // Malformed JSON from Gemini
      if (result.invalidJson) {
        logGeminiEvent('warn', 'invalid_json_response', { model, attempt: attempt + 1 });
        lastError = new GeminiServiceError(
          'AI_INVALID_RESPONSE',
          'The AI returned an incomplete response. Please try again.',
          502,
          true
        );
        // Retry once or move to fallback if model produced broken JSON
        if (attempt + 1 < maxAttempts) {
          const delayMs = computeBackoffDelayMs(attempt, null, options.randomImpl);
          if (options.deadlineMs - Date.now() > delayMs + MIN_ATTEMPT_BUDGET_MS) {
            await options.sleepImpl(delayMs);
            continue;
          }
        }
        break;
      }

      // Permanent errors: NEVER retry and NEVER waste fallback calls
      if (result.status === 400 || result.status === 401 || result.status === 403) {
        const errorReason =
          typeof result.rawMessage === 'string'
            ? result.rawMessage.replace(/[\r\n]+/g, ' ').trim().slice(0, 160)
            : undefined;
        logGeminiEvent('error', 'permanent_api_error', {
          model,
          httpStatus: result.status,
          attempt: attempt + 1,
          ...(errorReason ? { errorReason } : {})
        });
        throw buildFriendlyError(result.status, result.rawMessage, false);
      }

      // Model not found (404): record & switch immediately without overwriting an earlier 503/504/429 error
      if (result.status === 404) {
        notFoundModels.add(model);
        logGeminiEvent('warn', 'model_not_found_switching_fallback', {
          model,
          httpStatus: 404
        });
        if (!lastError) {
          lastError = buildFriendlyError(404, result.rawMessage, false);
        }
        break;
      }

      // HTTP 429: distinguish exhausted quota vs. temporary rate limit
      if (result.status === 429) {
        const quotaExhausted = isQuotaExhausted429(result.rawMessage);
        lastError = buildFriendlyError(429, result.rawMessage, quotaExhausted);
        logGeminiEvent('warn', quotaExhausted ? 'quota_exhausted' : 'temporary_rate_limit', {
          model,
          httpStatus: 429,
          attempt: attempt + 1,
          retryAfterMs: result.retryAfterMs
        });
        if (quotaExhausted) {
          // Do not retry same model; immediately try fallback model if configured
          break;
        }
      } else if (result.timedOut) {
        lastError = new GeminiServiceError(
          'AI_TIMEOUT',
          'The AI service took too long to respond. Please try again in a moment.',
          504,
          true
        );
        logGeminiEvent('warn', 'attempt_timeout', { model, attempt: attempt + 1 });
      } else if (result.networkError) {
        lastError = new GeminiServiceError(
          'AI_GENERATION_FAILED',
          'Temporary network issue while reaching our AI service. Please try again.',
          502,
          true
        );
        logGeminiEvent('warn', 'network_error', { model, attempt: attempt + 1 });
      } else {
        const errorReason =
          typeof result.rawMessage === 'string'
            ? result.rawMessage.replace(/[\r\n]+/g, ' ').trim().slice(0, 160)
            : undefined;
        lastError = buildFriendlyError(result.status, result.rawMessage, false);
        logGeminiEvent('warn', 'transient_http_error', {
          model,
          httpStatus: result.status,
          attempt: attempt + 1,
          retryAfterMs: result.retryAfterMs,
          ...(errorReason ? { errorReason } : {})
        });
      }

      const isTransient =
        TRANSIENT_HTTP_STATUSES.has(result.status) ||
        result.status === 429 ||
        Boolean(result.timedOut) ||
        Boolean(result.networkError);

      if (!isTransient || attempt + 1 >= maxAttempts) {
        break;
      }

      // If a fallback model already timed out, advance immediately to the next model
      // instead of burning another full timeout window on the same slow model.
      if (isFallback && result.timedOut) {
        break;
      }

      const delayMs = computeBackoffDelayMs(attempt, result.retryAfterMs, options.randomImpl);
      const remainingAfterSleep = options.deadlineMs - (Date.now() + delayMs);
      if (remainingAfterSleep < MIN_ATTEMPT_BUDGET_MS) {
        logGeminiEvent('warn', 'skipping_retry_budget_guard', {
          model,
          nextAttempt: attempt + 2,
          delayMs,
          remainingAfterSleep
        });
        break;
      }

      logGeminiEvent('info', 'scheduling_retry', {
        model,
        nextAttempt: attempt + 2,
        delayMs
      });
      await options.sleepImpl(delayMs);
    }

    if (
      modelIdx + 1 >= modelsToTry.length &&
      options.enableModelDiscovery &&
      !discoveryAttempted &&
      options.deadlineMs - Date.now() >= MIN_ATTEMPT_BUDGET_MS
    ) {
      discoveryAttempted = true;
      const discovered = await discoverActiveFlashModels(options.apiKey, options.fetchImpl);
      let added = 0;
      for (const candidate of discovered) {
        if (added >= 4) break;
        if (!modelsToTry.includes(candidate) && !notFoundModels.has(candidate)) {
          modelsToTry.push(candidate);
          added += 1;
        }
      }
    }

    if (modelIdx + 1 < modelsToTry.length) {
      logGeminiEvent('info', 'switching_to_fallback_model', {
        fromModel: model,
        toModel: modelsToTry[modelIdx + 1]
      });
    }
  }

  throw (
    lastError ||
    new GeminiServiceError('AI_HIGH_DEMAND', HIGH_DEMAND_USER_MESSAGE, 503, true)
  );
}

/**
 * Generates validated, timestamp-grounded study notes from already-extracted transcript segments.
 * Reuses the same transcript across all retries and fallback models (zero extra Supadata calls).
 */
export async function generateStructuredNotes(
  meta: VideoMetadata,
  segments: TranscriptSegment[],
  options?: {
    apiKey?: string;
    model?: string;
    fallbackModel?: string | null;
    timeoutMs?: number;
    totalBudgetMs?: number;
    maxRetries?: number;
    maxCharsPerChunk?: number;
    enableModelDiscovery?: boolean;
    fetchImpl?: typeof fetch;
    sleepImpl?: (ms: number) => Promise<void>;
    randomImpl?: () => number;
  }
): Promise<{ notes: StructuredStudyNotes; chunkCount: number; modelUsed: string; fallbackUsed: boolean }> {
  const apiKey = options?.apiKey ?? readEnv('GEMINI_API_KEY');

  if (!apiKey || !apiKey.trim()) {
    throw new GeminiServiceError(
      'AI_CONFIGURATION_ERROR',
      'AI service is not configured on the server. Set GEMINI_API_KEY in Supabase Edge Function Secrets.',
      500,
      false
    );
  }

  const primaryModel = options?.model ?? readEnv('GEMINI_MODEL') ?? DEFAULT_PRIMARY_MODEL;
  const envFallback = readEnv('GEMINI_FALLBACK_MODEL');
  const envSecondaryRaw = readEnv('GEMINI_SECONDARY_FALLBACK_MODELS');
  const defaultFallback =
    primaryModel === DEFAULT_FALLBACK_MODEL ? DEFAULT_PRIMARY_MODEL : DEFAULT_FALLBACK_MODEL;

  let fallbackModels: string[] = [];
  if (options?.fallbackModel === null) {
    fallbackModels = [];
  } else if (typeof options?.fallbackModel === 'string' && options.fallbackModel.trim()) {
    fallbackModels = [options.fallbackModel.trim()];
  } else {
    const firstFallback = envFallback ?? defaultFallback;
    const secondaryList = envSecondaryRaw
      ? envSecondaryRaw
          .split(',')
          .map((m) => m.trim())
          .filter(Boolean)
      : [...DEFAULT_SECONDARY_FALLBACK_MODELS];
    fallbackModels = [firstFallback, ...secondaryList].filter(
      (m, idx, arr) => m && m !== primaryModel && arr.indexOf(m) === idx
    );
  }

  const attemptTimeoutMs = options?.timeoutMs ?? readPositiveIntEnv('GEMINI_TIMEOUT_MS', 25_000);
  const totalBudgetMs =
    options?.totalBudgetMs ?? readPositiveIntEnv('GEMINI_TOTAL_BUDGET_MS', 105_000);
  const maxRetries = options?.maxRetries ?? readPositiveIntEnv('GEMINI_MAX_RETRIES', 2);
  const enableModelDiscovery =
    options?.enableModelDiscovery ?? readEnv('GEMINI_ENABLE_MODEL_DISCOVERY') === 'true';
  const fetchImpl = options?.fetchImpl ?? fetch;
  const sleepImpl = options?.sleepImpl ?? defaultSleep;
  const randomImpl = options?.randomImpl ?? Math.random;
  const deadlineMs = Date.now() + totalBudgetMs;

  const MAX_CHUNKS = 6;
  const baseChunkChars = options?.maxCharsPerChunk ?? DEFAULT_MAX_CHARS_PER_CHUNK;
  let chunks = chunkTranscriptSegments(segments, baseChunkChars);

  // Dynamically scale chunk size if an unusually dense transcript exceeds MAX_CHUNKS,
  // ensuring 100% video coverage without silently dropping trailing segments.
  if (chunks.length > MAX_CHUNKS) {
    const totalFormattedChars = segments.reduce((sum, seg) => sum + seg.text.length + 18, 0);
    const scaledChunkChars = Math.max(
      baseChunkChars,
      Math.ceil((totalFormattedChars / MAX_CHUNKS) * 1.15)
    );
    chunks = chunkTranscriptSegments(segments, scaledChunkChars);
  }
  let finalResult: { parsedJson: unknown; modelUsed: string; fallbackUsed: boolean };

  if (chunks.length === 1) {
    finalResult = await callGeminiWithResilience({
      apiKey: apiKey.trim(),
      primaryModel,
      fallbackModels,
      prompt: buildSinglePassPrompt(meta, chunks[0]),
      responseSchema: FINAL_NOTES_RESPONSE_SCHEMA,
      attemptTimeoutMs,
      maxRetries,
      deadlineMs,
      enableModelDiscovery,
      fetchImpl,
      sleepImpl,
      randomImpl
    });
  } else {
    const chunkResults: unknown[] = [];

    for (let i = 0; i < chunks.length; i += 3) {
      const batch = chunks.slice(i, i + 3);
      const batchPromises = batch.map((chunkSegs, offset) =>
        callGeminiWithResilience({
          apiKey: apiKey.trim(),
          primaryModel,
          fallbackModels,
          prompt: buildChunkPrompt(meta, chunkSegs, i + offset, chunks.length),
          responseSchema: CHUNK_SUMMARY_RESPONSE_SCHEMA,
          attemptTimeoutMs: Math.min(attemptTimeoutMs, 24_000),
          maxRetries: Math.min(maxRetries, 2),
          deadlineMs,
          enableModelDiscovery,
          fetchImpl,
          sleepImpl,
          randomImpl
        }).then((r) => r.parsedJson)
      );
      const settled = await Promise.all(batchPromises);
      chunkResults.push(...settled);
    }

    // Use a larger output budget for multi-chunk Reduce synthesis (3+ chunks / up to 3-hr lectures)
    // to prevent mid-JSON truncation while preserving full coverage through the final topics.
    const reduceMaxOutputTokens = chunks.length >= 3 ? 16_384 : 8_192;
    finalResult = await callGeminiWithResilience({
      apiKey: apiKey.trim(),
      primaryModel,
      fallbackModels,
      prompt: buildSynthesisPrompt(meta, chunkResults),
      responseSchema: FINAL_NOTES_RESPONSE_SCHEMA,
      attemptTimeoutMs: Math.min(attemptTimeoutMs, 25_000),
      maxRetries: Math.min(maxRetries, 2),
      deadlineMs,
      maxOutputTokens: reduceMaxOutputTokens,
      enableModelDiscovery,
      fetchImpl,
      sleepImpl,
      randomImpl
    });
  }

  const validation = validateAndGroundNotesPayload(finalResult.parsedJson, segments, meta.videoId);
  if (!validation.valid) {
    logGeminiEvent('error', 'schema_validation_failed', {
      model: finalResult.modelUsed,
      reason: validation.error
    });
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'The AI returned notes in an unexpected format. Please try again.',
      502,
      true
    );
  }

  return {
    notes: validation.notes,
    chunkCount: chunks.length,
    modelUsed: finalResult.modelUsed,
    fallbackUsed: finalResult.fallbackUsed
  };
}
