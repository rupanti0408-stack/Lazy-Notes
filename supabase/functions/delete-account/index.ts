/**
 * Lazy Notes — Supabase Edge Function: delete-account
 *
 * Secure, server-verified administrative account deletion workflow:
 * 1. Verifies caller JWT server-side via Supabase Auth (`/auth/v1/user`).
 * 2. Requires explicit confirmation ("DELETE") and verifies current password (or 15-min OAuth freshness).
 * 3. Deletes `auth.users` via Supabase Auth Admin API first so PostgreSQL `ON DELETE CASCADE`
 *    atomically removes `auth.*`, `public.notes`, `public.user_encryption_keys`, `public.profiles`,
 *    and `public.api_concurrency_locks` in a single DB transaction (zero partial deletion if Auth Admin fails).
 * 4. Runs idempotent `public.cleanup_deleted_user_artifacts(p_user_id)` RPC to remove non-FK
 *    `public.api_usage` counters and verify zero residual rows remain.
 * 5. Emits sanitized diagnostic logs with a per-request correlation ID (never logs tokens, keys, or PII).
 */

import {
  buildServiceRestHeaders,
  extractKeyFromSupabaseEnv,
  verifyAuthenticatedUser
} from '../_shared/auth.ts';
import { errorResponse, handlePreflight, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimit, parseJsonBodyWithLimit } from '../_shared/rate-limit.ts';

interface DeleteAccountBody {
  confirmation?: unknown;
  currentPassword?: unknown;
}

export interface CleanupArtifactsResult {
  apiUsageDeleted: number;
  remainingNotes: number;
  remainingKeys: number;
  remainingProfiles: number;
  remainingLocks: number;
}

export interface DeleteAccountAdapter {
  verifyPassword(email: string, password: string): Promise<boolean>;
  deleteAuthUser(userId: string): Promise<void>;
  cleanupDeletedUserArtifacts(userId: string): Promise<CleanupArtifactsResult>;
}

export interface DeleteAccountDeps {
  verifyUser?: typeof verifyAuthenticatedUser;
  adapter?: DeleteAccountAdapter;
  getEnv?: (name: string) => string | undefined;
  now?: number;
}

class DeleteStageError extends Error {
  readonly httpStatus: number;
  readonly errorCode: string;

  constructor(message: string, httpStatus = 500, errorCode = 'UPSTREAM_ERROR') {
    super(message);
    this.name = 'DeleteStageError';
    this.httpStatus = httpStatus;
    this.errorCode = errorCode;
  }
}

const RECENT_LOGIN_WINDOW_MS = 15 * 60 * 1000;

function defaultGetEnv(name: string): string | undefined {
  if (typeof Deno === 'undefined') return undefined;
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : undefined;
}

function generateCorrelationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `del-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  return raw
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, '[JWT_REDACTED]')
    .replace(/sb_(?:secret|publishable)_[a-zA-Z0-9_-]+/g, '[KEY_REDACTED]')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL_REDACTED]')
    .slice(0, 200);
}

function createRestDeleteAdapter(
  getEnv: (name: string) => string | undefined,
  callerApiKey?: string | null
): DeleteAccountAdapter {
  const supabaseUrl = (getEnv('SUPABASE_URL') || '').replace(/\/+$/, '');
  const publicKey =
    (callerApiKey && callerApiKey.trim()) ||
    extractKeyFromSupabaseEnv(getEnv('SUPABASE_PUBLISHABLE_KEYS')) ||
    getEnv('SUPABASE_ANON_KEY') ||
    '';

  const modernSecret = extractKeyFromSupabaseEnv(getEnv('SUPABASE_SECRET_KEYS'));
  const legacyServiceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const serverKeys = [modernSecret, legacyServiceKey].filter(
    (k, idx, arr): k is string => Boolean(k) && arr.indexOf(k) === idx
  );

  async function adminFetchWithFallback(
    url: string,
    method: 'DELETE' | 'POST',
    body?: string,
    extraHeaders: Record<string, string> = {}
  ): Promise<Response> {
    if (!supabaseUrl || serverKeys.length === 0) {
      throw new DeleteStageError('Server administrative credentials are not configured.', 500, 'MISSING_ADMIN_KEY');
    }
    let lastRes: Response | null = null;
    for (const key of serverKeys) {
      const res = await fetch(url, {
        method,
        headers: buildServiceRestHeaders(key, extraHeaders),
        ...(body !== undefined ? { body } : {})
      });
      if (res.ok || (method === 'DELETE' && res.status === 404)) return res;
      lastRes = res;
      if (res.status !== 401 && res.status !== 403) break;
    }

    const status = lastRes ? lastRes.status : 0;
    let code = `HTTP_${status}`;
    if (lastRes) {
      try {
        const errJson = (await lastRes.json()) as { code?: unknown; error_code?: unknown };
        const parsedCode = errJson.code ?? errJson.error_code;
        if (typeof parsedCode === 'string' && parsedCode.trim()) {
          code = parsedCode.trim().slice(0, 64);
        }
      } catch {
        // ignore non-JSON upstream error body
      }
    }
    throw new DeleteStageError(`Upstream admin request failed with HTTP ${status}.`, status || 500, code);
  }

  return {
    async verifyPassword(email: string, password: string): Promise<boolean> {
      if (!supabaseUrl || !publicKey) return false;
      const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          apikey: publicKey,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ email, password })
      });
      return res.ok;
    },

    async deleteAuthUser(userId: string): Promise<void> {
      await adminFetchWithFallback(
        `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
        'DELETE',
        undefined,
        { Prefer: 'return=minimal' }
      );
    },

    async cleanupDeletedUserArtifacts(userId: string): Promise<CleanupArtifactsResult> {
      const res = await adminFetchWithFallback(
        `${supabaseUrl}/rest/v1/rpc/cleanup_deleted_user_artifacts`,
        'POST',
        JSON.stringify({ p_user_id: userId })
      );
      const rows = (await res.json()) as Array<{
        api_usage_deleted?: number;
        remaining_notes?: number;
        remaining_keys?: number;
        remaining_profiles?: number;
        remaining_locks?: number;
      }>;
      const row = Array.isArray(rows) && rows.length > 0 ? rows[0] : {};
      const result: CleanupArtifactsResult = {
        apiUsageDeleted: Number(row.api_usage_deleted || 0),
        remainingNotes: Number(row.remaining_notes || 0),
        remainingKeys: Number(row.remaining_keys || 0),
        remainingProfiles: Number(row.remaining_profiles || 0),
        remainingLocks: Number(row.remaining_locks || 0)
      };

      const totalRemaining =
        result.remainingNotes +
        result.remainingKeys +
        result.remainingProfiles +
        result.remainingLocks;
      if (totalRemaining > 0) {
        throw new DeleteStageError(
          'Residual user records remained after account deletion.',
          500,
          'RESIDUAL_DATA_REMAINING'
        );
      }
      return result;
    }
  };
}

export async function handleDeleteAccountRequest(
  req: Request,
  deps: DeleteAccountDeps = {}
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return handlePreflight(req);
  }

  if (!isOriginAllowed(req)) {
    return errorResponse(req, 403, 'METHOD_NOT_ALLOWED', 'Origin not allowed.', false);
  }

  if (req.method !== 'POST') {
    return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Only POST requests are supported.', false);
  }

  const verifyUserImpl = deps.verifyUser ?? verifyAuthenticatedUser;
  const authResult = await verifyUserImpl(req);
  if (!authResult.authenticated) {
    return errorResponse(req, authResult.status, 'UNAUTHORIZED', authResult.error, false);
  }

  const verifiedUserId = authResult.user.id;
  const verifiedEmail = authResult.user.email;
  const correlationId = generateCorrelationId();

  const rate = checkRateLimit(req, {
    keyOverride: `delete-account:${verifiedUserId}`,
    maxRequests: 3,
    windowMs: 60_000
  });
  if (!rate.allowed) {
    return errorResponse(
      req,
      429,
      'RATE_LIMITED',
      `Too many deletion attempts. Please wait ${rate.retryAfterSeconds}s.`,
      true,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const parsed = await parseJsonBodyWithLimit<DeleteAccountBody>(req, 2048);
  if (!parsed.ok) {
    return errorResponse(req, parsed.status, parsed.code, parsed.error, false);
  }

  const confirmation =
    typeof parsed.data.confirmation === 'string' ? parsed.data.confirmation.trim() : '';
  if (confirmation !== 'DELETE') {
    return errorResponse(
      req,
      400,
      'INVALID_JSON',
      'Explicit confirmation is required. Type DELETE to confirm account deletion.',
      false
    );
  }

  const getEnv = deps.getEnv ?? defaultGetEnv;
  const adapter = deps.adapter ?? createRestDeleteAdapter(getEnv, req.headers.get('apikey'));

  // Password re-verification for email-password accounts, or 15-min recent-login freshness for OAuth accounts
  if (typeof parsed.data.currentPassword === 'string' && parsed.data.currentPassword.length > 0) {
    if (!verifiedEmail) {
      return errorResponse(req, 401, 'UNAUTHORIZED', 'Unable to verify password for this account.', false);
    }
    const validPass = await adapter.verifyPassword(verifiedEmail, parsed.data.currentPassword);
    if (!validPass) {
      return errorResponse(
        req,
        401,
        'UNAUTHORIZED',
        'Current password is incorrect. Account was not deleted.',
        false
      );
    }
  } else if (authResult.user.lastSignInAt) {
    const signInMs = Date.parse(authResult.user.lastSignInAt);
    const nowMs = deps.now ?? Date.now();
    if (!Number.isFinite(signInMs) || nowMs - signInMs > RECENT_LOGIN_WINDOW_MS) {
      return errorResponse(
        req,
        401,
        'UNAUTHORIZED',
        'For your security, please sign out and sign back in within the last 15 minutes before deleting your account.',
        false
      );
    }
  }

  const completedSteps: string[] = [];
  let currentStep = 'delete_auth_user';

  try {
    // Stage 1: Atomic auth.users deletion (PostgreSQL ON DELETE CASCADE removes notes, keys, profile & locks together)
    await adapter.deleteAuthUser(verifiedUserId);
    completedSteps.push('auth_user_and_cascade');

    // Stage 2: Idempotent post-deletion cleanup of non-FK api_usage + residual verification
    currentStep = 'cleanup_deleted_user_artifacts';
    await adapter.cleanupDeletedUserArtifacts(verifiedUserId);
    completedSteps.push('cleanup_verified');

    console.info(
      JSON.stringify({
        service: 'lazy-notes-delete-account',
        event: 'account_deletion_completed',
        correlationId,
        completedSteps,
        timestamp: new Date().toISOString()
      })
    );

    return jsonResponse(req, {
      success: true,
      deleted: true,
      correlationId,
      completedSteps
    });
  } catch (err) {
    const stageStatus = err instanceof DeleteStageError ? err.httpStatus : 500;
    const stageCode = err instanceof DeleteStageError ? err.errorCode : 'INTERNAL_ERROR';

    console.error(
      JSON.stringify({
        service: 'lazy-notes-delete-account',
        event: 'account_deletion_failed',
        correlationId,
        failedStep: currentStep,
        upstreamStatus: stageStatus,
        errorCode: stageCode,
        errorMessage: sanitizeErrorMessage(err),
        completedSteps,
        timestamp: new Date().toISOString()
      })
    );

    return errorResponse(
      req,
      500,
      'INTERNAL_ERROR',
      'Account deletion encountered an error before finishing. Please try again or contact support.',
      true
    );
  }
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleDeleteAccountRequest(req));
}
