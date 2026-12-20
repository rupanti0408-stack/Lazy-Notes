/**
 * Lazy Notes — Supabase Edge Function: validate-url
 * Validates supported YouTube URL formats and extracts the canonical video ID.
 */

import { extractBearerToken, verifyAuthenticatedUser } from '../_shared/auth.ts';
import { errorResponse, handlePreflight, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import {
  enforcePerMinuteLimit,
  getClientIp,
  hashIpSubject,
  parseJsonBodyWithLimit,
  readPositiveIntEnv,
  type PersistentRateLimitStore
} from '../_shared/rate-limit.ts';
import { validateYouTubeUrl } from '../_shared/validators.ts';

interface ValidateUrlBody {
  url?: unknown;
}

export interface ValidateUrlDeps {
  rateLimitStore?: PersistentRateLimitStore | null;
  verifyUser?: typeof verifyAuthenticatedUser;
}

export async function handleValidateUrlRequest(
  req: Request,
  deps: ValidateUrlDeps = {}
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

  let subjectKey = await hashIpSubject(getClientIp(req));
  if (extractBearerToken(req)) {
    const verifyImpl = deps.verifyUser ?? verifyAuthenticatedUser;
    const authRes = await verifyImpl(req);
    if (authRes.authenticated) {
      subjectKey = `user:${authRes.user.id}`;
    }
  }

  const limit = readPositiveIntEnv('RL_VALIDATE_PER_MIN', 20);
  const rate = await enforcePerMinuteLimit(req, {
    subjectKey,
    endpoint: 'validate-url',
    limit,
    store: deps.rateLimitStore
  });
  if (!rate.allowed) {
    return errorResponse(
      req,
      429,
      'RATE_LIMITED',
      `Too many URL validation requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
      true,
      { 'Retry-After': String(rate.retryAfterSeconds) },
      { retryAfterSeconds: rate.retryAfterSeconds }
    );
  }

  const parsedBody = await parseJsonBodyWithLimit<ValidateUrlBody>(req, 2048);
  if (!parsedBody.ok) {
    return errorResponse(req, parsedBody.status, parsedBody.code, parsedBody.error, false);
  }

  const result = validateYouTubeUrl(parsedBody.data.url);
  if (!result.valid) {
    return errorResponse(
      req,
      400,
      result.code || 'INVALID_URL',
      result.error || 'Invalid YouTube URL.',
      false
    );
  }

  return jsonResponse(req, {
    success: true,
    valid: true,
    videoId: result.videoId,
    canonicalUrl: result.canonicalUrl
  });
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleValidateUrlRequest(req));
}
