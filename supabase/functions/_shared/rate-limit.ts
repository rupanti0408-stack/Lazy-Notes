/**
 * Lazy Notes — Persistent PostgreSQL Rate Limiting, Concurrency Locks & Body Size Guard
 *
 * Architecture:
 * - Primary store: Atomic PostgreSQL RPCs (`consume_rate_limit`, `acquire_generation_lock`,
 *   `release_generation_lock`, `get_generation_quota_status`) invoked server-side using
 *   modern `sb_secret_...` or legacy JWT service keys (never exposed to frontend).
 * - Fail-safe behavior:
 *   - Expensive AI endpoints (`generate-notes`): fail-closed (`503`) if rate-limit DB is unreachable.
 *   - Lightweight endpoints (`validate-url`, `notes-crypto`): degrade gracefully to the per-isolate
 *     in-memory sliding window with structured warning logs.
 */

import { buildServiceRestHeaders, extractKeyFromSupabaseEnv } from './auth.ts';
import type { QuotaSnapshot } from './types.ts';

interface RateWindowEntry {
  timestamps: number[];
}

const ipStore = new Map<string, RateWindowEntry>();

export function readPositiveIntEnv(
  name: string,
  fallback: number,
  getEnv?: (key: string) => string | undefined
): number {
  const raw = getEnv
    ? getEnv(name)
    : typeof Deno !== 'undefined'
      ? Deno.env.get(name)
      : undefined;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    'unknown-client'
  );
}

/**
 * Produces a short SHA-256 hash of an IP address so raw IPs are not stored in `api_usage`.
 */
export async function hashIpSubject(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(`lazy-notes-ip:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `ip:${hex}`;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-memory per-isolate sliding-window limiter (used as fallback for lightweight endpoints
 * and in unit tests when no persistent DB adapter is configured).
 */
export function checkRateLimit(
  req: Request,
  options?: { maxRequests?: number; windowMs?: number; now?: number; keyOverride?: string }
): RateLimitResult {
  const maxRequests = options?.maxRequests ?? readPositiveIntEnv('RATE_LIMIT_MAX_REQUESTS', 10);
  const windowMs = options?.windowMs ?? readPositiveIntEnv('RATE_LIMIT_WINDOW_MS', 60_000);
  const now = options?.now ?? Date.now();

  const clientKey = options?.keyOverride || getClientIp(req);
  const entry = ipStore.get(clientKey) || { timestamps: [] };

  const cutoff = now - windowMs;
  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

  if (entry.timestamps.length >= maxRequests) {
    const oldestInWindow = entry.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
    ipStore.set(clientKey, entry);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  entry.timestamps.push(now);
  ipStore.set(clientKey, entry);

  if (ipStore.size > 1000) {
    for (const [key, val] of ipStore.entries()) {
      const active = val.timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) ipStore.delete(key);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.timestamps.length),
    retryAfterSeconds: 0
  };
}

export function resetRateLimitStoreForTests(): void {
  ipStore.clear();
}

/* ==========================================================================
   Persistent PostgreSQL Rate-Limit & Concurrency Lock Store
   ========================================================================== */

export interface ConsumeRpcRow {
  allowed: boolean;
  current_count: number;
  remaining: number;
  retry_after_seconds: number;
  window_reset_at: string;
}

export interface LockRpcRow {
  acquired: boolean;
  retry_after_seconds: number;
}

export interface QuotaRpcRow {
  hourly_used: number;
  hourly_remaining: number;
  hourly_reset_at: string;
  daily_used: number;
  daily_remaining: number;
  daily_reset_at: string;
}

export interface PersistentRateLimitStore {
  consume(
    subjectKey: string,
    endpoint: string,
    windowType: 'minute' | 'hour' | 'day',
    limit: number
  ): Promise<ConsumeRpcRow>;
  acquireLock(userId: string, lockToken: string, ttlSeconds: number): Promise<LockRpcRow>;
  releaseLock(userId: string, lockToken: string): Promise<void>;
  getQuotaStatus(subjectKey: string, hourlyLimit: number, dailyLimit: number): Promise<QuotaRpcRow>;
}

function defaultGetEnv(name: string): string | undefined {
  if (typeof Deno === 'undefined') return undefined;
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : undefined;
}

export function createPersistentRateLimitStore(
  getEnv: (name: string) => string | undefined = defaultGetEnv
): PersistentRateLimitStore | null {
  const supabaseUrl = (getEnv('SUPABASE_URL') || '').replace(/\/+$/, '');
  const modernSecret = extractKeyFromSupabaseEnv(getEnv('SUPABASE_SECRET_KEYS'));
  const legacyServiceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const candidateKeys = [modernSecret, legacyServiceKey].filter(
    (k, idx, arr): k is string => Boolean(k) && arr.indexOf(k) === idx
  );

  if (!supabaseUrl || candidateKeys.length === 0) {
    return null;
  }

  async function callRpc<T>(fnName: string, body: Record<string, unknown>): Promise<T> {
    const url = `${supabaseUrl}/rest/v1/rpc/${fnName}`;
    let lastStatus = 0;

    for (const key of candidateKeys) {
      const res = await fetch(url, {
        method: 'POST',
        headers: buildServiceRestHeaders(key),
        body: JSON.stringify(body)
      });
      if (res.ok) {
        const text = await res.text();
        if (!text.trim()) return undefined as T;
        return JSON.parse(text) as T;
      }
      lastStatus = res.status;
      if (res.status !== 401 && res.status !== 403) break;
    }

    throw new Error(`Rate-limit RPC ${fnName} failed with HTTP ${lastStatus}`);
  }

  return {
    async consume(subjectKey, endpoint, windowType, limit): Promise<ConsumeRpcRow> {
      const rows = await callRpc<ConsumeRpcRow[]>('consume_rate_limit', {
        p_subject_key: subjectKey,
        p_endpoint: endpoint,
        p_window_type: windowType,
        p_limit: limit
      });
      if (!Array.isArray(rows) || !rows[0]) {
        throw new Error('consume_rate_limit returned empty result');
      }
      return rows[0];
    },

    async acquireLock(userId, lockToken, ttlSeconds): Promise<LockRpcRow> {
      const rows = await callRpc<LockRpcRow[]>('acquire_generation_lock', {
        p_user_id: userId,
        p_lock_token: lockToken,
        p_ttl_seconds: ttlSeconds
      });
      if (!Array.isArray(rows) || !rows[0]) {
        throw new Error('acquire_generation_lock returned empty result');
      }
      return rows[0];
    },

    async releaseLock(userId, lockToken): Promise<void> {
      await callRpc<void>('release_generation_lock', {
        p_user_id: userId,
        p_lock_token: lockToken
      });
    },

    async getQuotaStatus(subjectKey, hourlyLimit, dailyLimit): Promise<QuotaRpcRow> {
      const rows = await callRpc<QuotaRpcRow[]>('get_generation_quota_status', {
        p_subject_key: subjectKey,
        p_hourly_limit: hourlyLimit,
        p_daily_limit: dailyLimit
      });
      if (!Array.isArray(rows) || !rows[0]) {
        throw new Error('get_generation_quota_status returned empty result');
      }
      return rows[0];
    }
  };
}

/**
 * Enforces a per-minute rate limit for lightweight endpoints (`validate-url`, `notes-crypto`).
 * Uses PostgreSQL atomic RPC when available, falling back to in-memory limiter if DB is unavailable.
 */
export async function enforcePerMinuteLimit(
  req: Request,
  options: {
    subjectKey: string;
    endpoint: string;
    limit: number;
    store?: PersistentRateLimitStore | null;
    getEnv?: (name: string) => string | undefined;
  }
): Promise<RateLimitResult> {
  const store =
    options.store !== undefined ? options.store : createPersistentRateLimitStore(options.getEnv);

  if (store) {
    try {
      const row = await store.consume(options.subjectKey, options.endpoint, 'minute', options.limit);
      return {
        allowed: row.allowed,
        remaining: row.remaining,
        retryAfterSeconds: row.retry_after_seconds
      };
    } catch {
      console.warn(
        JSON.stringify({
          service: 'lazy-notes-rate-limit',
          event: 'rate_limit_db_fallback',
          endpoint: options.endpoint,
          timestamp: new Date().toISOString()
        })
      );
    }
  }

  return checkRateLimit(req, {
    keyOverride: `${options.endpoint}:${options.subjectKey}`,
    maxRequests: options.limit,
    windowMs: 60_000
  });
}

export type GenerationQuotaDecision =
  | { allowed: true; quota: QuotaSnapshot }
  | {
      allowed: false;
      serviceUnavailable?: false;
      scope: 'hourly' | 'daily' | 'global';
      retryAfterSeconds: number;
      message: string;
      quota: QuotaSnapshot;
    }
  | {
      allowed: false;
      serviceUnavailable: true;
      message: string;
    };

export const DEFAULT_MAX_GUEST_VIDEO_DURATION_MINUTES = 120;
export const DEFAULT_MAX_GUEST_VIDEO_DURATION_SECONDS =
  DEFAULT_MAX_GUEST_VIDEO_DURATION_MINUTES * 60; // 7200
export const DEFAULT_MAX_VIDEO_DURATION_MINUTES = 180;
export const DEFAULT_MAX_VIDEO_DURATION_SECONDS = DEFAULT_MAX_VIDEO_DURATION_MINUTES * 60; // 10800

export function getGenerationLimits(getEnv?: (name: string) => string | undefined) {
  return {
    hourlyLimit: readPositiveIntEnv('RL_GENERATE_HOURLY', 5, getEnv),
    dailyLimit: readPositiveIntEnv('RL_GENERATE_DAILY', 15, getEnv),
    globalDailyLimit: readPositiveIntEnv('RL_GENERATE_GLOBAL_DAILY', 60, getEnv),
    lockTtlSeconds: readPositiveIntEnv('RL_GENERATE_LOCK_TTL_SEC', 150, getEnv),
    maxGuestVideoDurationSeconds: readPositiveIntEnv(
      'MAX_GUEST_VIDEO_DURATION_SECONDS',
      DEFAULT_MAX_GUEST_VIDEO_DURATION_SECONDS,
      getEnv
    ),
    maxVideoDurationSeconds: readPositiveIntEnv(
      'MAX_VIDEO_DURATION_SECONDS',
      DEFAULT_MAX_VIDEO_DURATION_SECONDS,
      getEnv
    )
  };
}

/**
 * Enforces hourly, daily, and application-wide global quotas for `generate-notes`.
 * Fails CLOSED (returns serviceUnavailable) if persistent storage is unreachable so
 * third-party Gemini/Supadata APIs cannot be drained unchecked.
 */
export async function enforceGenerationQuotas(
  userId: string,
  store: PersistentRateLimitStore | null,
  getEnv?: (name: string) => string | undefined
): Promise<GenerationQuotaDecision> {
  const { hourlyLimit, dailyLimit, globalDailyLimit } = getGenerationLimits(getEnv);
  const subjectKey = `user:${userId}`;

  if (!store) {
    return {
      allowed: false,
      serviceUnavailable: true,
      message: 'Rate-limiting service is temporarily unavailable. Please try again shortly.'
    };
  }

  try {
    // 1. Check application-wide daily cap first (protects against multi-account abuse)
    const globalRow = await store.consume('global', 'generate-notes', 'day', globalDailyLimit);
    if (!globalRow.allowed) {
      const status = await store
        .getQuotaStatus(subjectKey, hourlyLimit, dailyLimit)
        .catch(() => null);
      return {
        allowed: false,
        scope: 'global',
        retryAfterSeconds: globalRow.retry_after_seconds,
        message: 'Lazy Notes has reached its daily AI generation capacity. Please try again later.',
        quota: {
          hourlyLimit,
          hourlyRemaining: status ? status.hourly_remaining : 0,
          dailyLimit,
          dailyRemaining: status ? status.daily_remaining : 0
        }
      };
    }

    // 2. Check per-user hourly limit (5/hr)
    const hourlyRow = await store.consume(subjectKey, 'generate-notes', 'hour', hourlyLimit);
    if (!hourlyRow.allowed) {
      const status = await store
        .getQuotaStatus(subjectKey, hourlyLimit, dailyLimit)
        .catch(() => null);
      const mins = Math.max(1, Math.ceil(hourlyRow.retry_after_seconds / 60));
      return {
        allowed: false,
        scope: 'hourly',
        retryAfterSeconds: hourlyRow.retry_after_seconds,
        message: `You have reached your hourly limit (${hourlyLimit} notes/hour). Try again in about ${mins} min.`,
        quota: {
          hourlyLimit,
          hourlyRemaining: 0,
          hourlyResetAt: hourlyRow.window_reset_at,
          dailyLimit,
          dailyRemaining: status ? status.daily_remaining : dailyLimit,
          dailyResetAt: status ? status.daily_reset_at : undefined
        }
      };
    }

    // 3. Check per-user daily limit (15/day)
    const dailyRow = await store.consume(subjectKey, 'generate-notes', 'day', dailyLimit);
    if (!dailyRow.allowed) {
      const hrs = Math.max(1, Math.ceil(dailyRow.retry_after_seconds / 3600));
      return {
        allowed: false,
        scope: 'daily',
        retryAfterSeconds: dailyRow.retry_after_seconds,
        message: `You have reached your daily limit (${dailyLimit} notes/day). Your quota resets in about ${hrs} hour(s).`,
        quota: {
          hourlyLimit,
          hourlyRemaining: hourlyRow.remaining,
          hourlyResetAt: hourlyRow.window_reset_at,
          dailyLimit,
          dailyRemaining: 0,
          dailyResetAt: dailyRow.window_reset_at
        }
      };
    }

    return {
      allowed: true,
      quota: {
        hourlyLimit,
        hourlyRemaining: hourlyRow.remaining,
        hourlyResetAt: hourlyRow.window_reset_at,
        dailyLimit,
        dailyRemaining: dailyRow.remaining,
        dailyResetAt: dailyRow.window_reset_at
      }
    };
  } catch {
    console.error(
      JSON.stringify({
        service: 'lazy-notes-rate-limit',
        event: 'generation_quota_storage_error',
        timestamp: new Date().toISOString()
      })
    );
    return {
      allowed: false,
      serviceUnavailable: true,
      message: 'Our usage protection service is temporarily unavailable. Please try again in a moment.'
    };
  }
}

const DANGEROUS_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasDangerousJsonKey(value: unknown, depth = 0): boolean {
  if (depth > 20 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousJsonKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_JSON_KEYS.has(key)) {
      return true;
    }
    if (hasDangerousJsonKey(obj[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Safely parses a JSON request body while enforcing strict Content-Type,
 * maximum byte size, and prototype-pollution key rejection.
 */
export async function parseJsonBodyWithLimit<T>(
  req: Request,
  maxBytes = 4096
): Promise<
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      code: 'UNSUPPORTED_MEDIA_TYPE' | 'PAYLOAD_TOO_LARGE' | 'INVALID_JSON';
      error: string;
    }
> {
  const contentTypeHeader = req.headers.get('content-type') || '';
  const mediaType = contentTypeHeader.split(';')[0]?.trim().toLowerCase() || '';
  if (mediaType !== 'application/json') {
    return {
      ok: false,
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      error: 'Content-Type must be application/json.'
    };
  }

  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Request payload exceeds the ${maxBytes}-byte limit.`
      };
    }
  }

  let rawText = '';
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Unable to read request body.'
    };
  }

  const actualBytes = new TextEncoder().encode(rawText).byteLength;
  if (actualBytes > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      error: `Request payload exceeds the ${maxBytes}-byte limit.`
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Request body must be valid JSON.'
    };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_JSON',
        error: 'Request body must be a JSON object.'
      };
    }
    if (hasDangerousJsonKey(parsed)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_JSON',
        error: 'Request payload contains disallowed property names.'
      };
    }
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Malformed JSON in request body.'
    };
  }
}
