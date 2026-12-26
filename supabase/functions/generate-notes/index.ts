/**
 * Lazy Notes — Supabase Edge Function: generate-notes
 *
 * Orchestrates the complete backend pipeline:
 * 1. CORS + Method + Rate Limit + Body Size Guard
 * 2. YouTube URL validation & Video ID extraction
 * 3. Timestamped transcript extraction & preprocessing
 * 4. Public YouTube metadata retrieval (oEmbed)
 * 5. Prompt-injection-hardened Gemini structured note generation
 * 6. Strict JSON schema validation & transcript-grounded timestamps
 */

import { verifyAuthenticatedUser } from '../_shared/auth.ts';
import { errorResponse, handlePreflight, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { GeminiServiceError, generateStructuredNotes } from '../_shared/gemini.ts';
import {
  checkRateLimit,
  createPersistentRateLimitStore,
  enforceGenerationQuotas,
  getClientIp,
  getGenerationLimits,
  hashIpSubject,
  parseJsonBodyWithLimit,
  type PersistentRateLimitStore
} from '../_shared/rate-limit.ts';
import {
  DURATION_UNVERIFIED_MESSAGE,
  fetchVideoMetadata,
  fetchYouTubeTranscript,
  TranscriptServiceError,
  VIDEO_TOO_LONG_GUEST_MESSAGE,
  VIDEO_TOO_LONG_USER_MESSAGE
} from '../_shared/transcript.ts';
import type { GenerateNotesResponse } from '../_shared/types.ts';
import { validateYouTubeUrl } from '../_shared/validators.ts';

interface GenerateNotesBody {
  url?: unknown;
  lang?: unknown;
  guestMode?: unknown;
}

export interface GenerateNotesDeps {
  verifyUser?: typeof verifyAuthenticatedUser;
  rateLimitStore?: PersistentRateLimitStore | null;
  getEnv?: (name: string) => string | undefined;
  fetchTranscript?: typeof fetchYouTubeTranscript;
  fetchMetadata?: typeof fetchVideoMetadata;
  generateNotes?: typeof generateStructuredNotes;
}

function estimateReadingAndSavedTime(
  notes: GenerateNotesResponse['notes'],
  durationSeconds: number
): { readingTime: string; timeSaved: string } {
  const words = [
    notes.overview,
    notes.summary,
    ...notes.topics.flatMap((t) => [t.heading, t.summary, ...t.bullets]),
    ...notes.definitions.map((d) => `${d.term} ${d.definition}`),
    ...notes.coreConcepts.map((c) => `${c.concept} ${c.explanation}`),
    ...notes.keyTakeaways,
    ...notes.quickRevisionPoints
  ]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

  const readMins = Math.max(2, Math.ceil(words / 220));
  const videoMins = Math.max(1, Math.round(durationSeconds / 60));
  const savedMins = Math.max(0, videoMins - readMins);

  return {
    readingTime: `~${readMins} min read`,
    timeSaved: savedMins > 0 ? `Saved ~${savedMins} mins` : 'Quick summary'
  };
}

export async function handleGenerateNotesRequest(
  req: Request,
  deps: GenerateNotesDeps = {}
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

  // Server-side JWT verification via Supabase Auth (never trust client-supplied user IDs).
  // Supports explicit `guestMode: true` ONLY when no Authorization header is sent;
  // any invalid/expired Authorization header is strictly rejected with HTTP 401.
  const hasAuthHeader = Boolean(req.headers.get('authorization')?.trim());
  const verifyUserImpl = deps.verifyUser ?? verifyAuthenticatedUser;
  let verifiedUserId: string | null = null;
  let isGuestMode = false;
  let parsedBody: Awaited<ReturnType<typeof parseJsonBodyWithLimit<GenerateNotesBody>>>;

  if (hasAuthHeader) {
    const authResult = await verifyUserImpl(req);
    if (!authResult.authenticated) {
      return errorResponse(
        req,
        authResult.status,
        'UNAUTHORIZED',
        authResult.error,
        false
      );
    }
    verifiedUserId = authResult.user.id;
    parsedBody = await parseJsonBodyWithLimit<GenerateNotesBody>(req, 4096);
    if (!parsedBody.ok) {
      return errorResponse(req, parsedBody.status, parsedBody.code, parsedBody.error, false);
    }
  } else {
    parsedBody = await parseJsonBodyWithLimit<GenerateNotesBody>(req, 4096);
    if (!parsedBody.ok) {
      return errorResponse(req, parsedBody.status, parsedBody.code, parsedBody.error, false);
    }
    if (parsedBody.data.guestMode !== true) {
      const authResult = await verifyUserImpl(req);
      if (!authResult.authenticated) {
        return errorResponse(
          req,
          authResult.status,
          'UNAUTHORIZED',
          authResult.error,
          false
        );
      }
      verifiedUserId = authResult.user.id;
    } else {
      isGuestMode = true;
    }
  }

  // Validate YouTube URL BEFORE acquiring lock or consuming quota (0 quota cost on invalid input)
  const validation = validateYouTubeUrl(parsedBody.data.url);
  if (!validation.valid || !validation.videoId || !validation.canonicalUrl) {
    return errorResponse(
      req,
      400,
      validation.code || 'INVALID_URL',
      validation.error || 'Invalid YouTube URL.',
      false
    );
  }

  const limits = getGenerationLimits(deps.getEnv);
  const persistentStore =
    deps.rateLimitStore !== undefined
      ? deps.rateLimitStore
      : createPersistentRateLimitStore(deps.getEnv);

  // If running under unit test without persistentStore AND not explicitly forced to fail-closed,
  // allow in-memory check ONLY when Deno is undefined and rateLimitStore was omitted.
  const usePersistent = persistentStore !== null || deps.rateLimitStore === null || typeof Deno !== 'undefined';

  let lockToken: string | null = null;
  let quotaSnapshot: GenerateNotesResponse['quota'] | undefined;

  if (isGuestMode) {
    // Guest mode: strictly enforce 1 free generation per day per SHA-256 hashed IP (atomic in PostgreSQL)
    const guestSubject = `guest_${await hashIpSubject(getClientIp(req))}`;
    if (usePersistent) {
      if (!persistentStore) {
        return errorResponse(
          req,
          503,
          'SERVICE_UNAVAILABLE',
          'Our usage protection service is temporarily unavailable. Please try again in a moment.',
          true,
          { 'Retry-After': '15' },
          { retryAfterSeconds: 15 }
        );
      }
      try {
        const guestRow = await persistentStore.consume(guestSubject, 'generate-notes', 'day', 1);
        if (!guestRow.allowed) {
          return errorResponse(
            req,
            429,
            'GUEST_LIMIT_REACHED',
            'You have used your 1 free guest note generation. Create a free account or log in to generate and save more study notes.',
            false,
            { 'Retry-After': String(guestRow.retry_after_seconds || 86400) },
            { retryAfterSeconds: guestRow.retry_after_seconds || 86400 }
          );
        }
        const globalRow = await persistentStore.consume(
          'global',
          'generate-notes',
          'day',
          limits.globalDailyLimit
        );
        if (!globalRow.allowed) {
          return errorResponse(
            req,
            429,
            'RATE_LIMITED',
            'Lazy Notes has reached its application-wide daily generation capacity. Please sign in or try again later.',
            true,
            { 'Retry-After': String(globalRow.retry_after_seconds || 300) },
            { retryAfterSeconds: globalRow.retry_after_seconds || 300 }
          );
        }
      } catch {
        return errorResponse(
          req,
          503,
          'SERVICE_UNAVAILABLE',
          'Our usage protection service is temporarily unavailable. Please try again in a moment.',
          true,
          { 'Retry-After': '15' },
          { retryAfterSeconds: 15 }
        );
      }
    } else {
      const rate = checkRateLimit(req, { maxRequests: 1, windowMs: 86_400_000, keyOverride: guestSubject });
      if (!rate.allowed) {
        return errorResponse(
          req,
          429,
          'GUEST_LIMIT_REACHED',
          'You have used your 1 free guest note generation. Create a free account or log in to generate and save more study notes.',
          false,
          { 'Retry-After': String(rate.retryAfterSeconds) },
          { retryAfterSeconds: rate.retryAfterSeconds }
        );
      }
    }
  } else if (usePersistent && verifiedUserId) {
    if (!persistentStore) {
      return errorResponse(
        req,
        503,
        'SERVICE_UNAVAILABLE',
        'Our usage protection service is temporarily unavailable. Please try again in a moment.',
        true,
        { 'Retry-After': '15' },
        { retryAfterSeconds: 15 }
      );
    }

    // 1. Acquire per-user concurrency lock (max 1 active generation per user)
    lockToken = crypto.randomUUID();
    try {
      const lockResult = await persistentStore.acquireLock(
        verifiedUserId,
        lockToken,
        limits.lockTtlSeconds
      );
      if (!lockResult.acquired) {
        lockToken = null;
        return errorResponse(
          req,
          429,
          'CONCURRENT_REQUEST',
          'You already have a note generation in progress. Please wait for it to finish before starting another.',
          true,
          { 'Retry-After': String(lockResult.retry_after_seconds) },
          { retryAfterSeconds: lockResult.retry_after_seconds }
        );
      }
    } catch {
      lockToken = null;
      return errorResponse(
        req,
        503,
        'SERVICE_UNAVAILABLE',
        'Our usage protection service is temporarily unavailable. Please try again in a moment.',
        true,
        { 'Retry-After': '15' },
        { retryAfterSeconds: 15 }
      );
    }
  } else if (verifiedUserId) {
    const rate = checkRateLimit(req, { keyOverride: `user:${verifiedUserId}` });
    if (!rate.allowed) {
      return errorResponse(
        req,
        429,
        'RATE_LIMITED',
        `Rate limit reached. Please wait ${rate.retryAfterSeconds} seconds before generating more notes.`,
        true,
        { 'Retry-After': String(rate.retryAfterSeconds) },
        { retryAfterSeconds: rate.retryAfterSeconds }
      );
    }
  }

  const preferredLang =
    typeof parsedBody.data.lang === 'string' && parsedBody.data.lang.trim()
      ? parsedBody.data.lang.trim()
      : undefined;

  const fetchTranscriptImpl = deps.fetchTranscript ?? fetchYouTubeTranscript;
  const fetchMetadataImpl = deps.fetchMetadata ?? fetchVideoMetadata;
  const generateNotesImpl = deps.generateNotes ?? generateStructuredNotes;

  try {
    // 2. Enforce persistent hourly (5/hr), daily (15/day), and global daily quotas for authenticated users
    if (!isGuestMode && verifiedUserId && usePersistent && persistentStore) {
      const quotaDecision = await enforceGenerationQuotas(
        verifiedUserId,
        persistentStore,
        deps.getEnv
      );
      if (!quotaDecision.allowed) {
        if (quotaDecision.serviceUnavailable) {
          return errorResponse(
            req,
            503,
            'SERVICE_UNAVAILABLE',
            quotaDecision.message,
            true,
            { 'Retry-After': '15' },
            { retryAfterSeconds: 15 }
          );
        }
        return errorResponse(
          req,
          429,
          'RATE_LIMITED',
          quotaDecision.message,
          true,
          { 'Retry-After': String(quotaDecision.retryAfterSeconds) },
          {
            retryAfterSeconds: quotaDecision.retryAfterSeconds,
            quota: quotaDecision.quota
          }
        );
      }
      quotaSnapshot = quotaDecision.quota;
    }

    // 3. Extract transcript with original timestamps
    const transcript = await fetchTranscriptImpl(validation.videoId, validation.canonicalUrl, {
      lang: preferredLang
    });

    // 4. Enforce tiered maximum supported video duration server-side before invoking Gemini:
    //    - Guest users: 120 minutes (7,200s)
    //    - Authenticated users: 180 minutes (10,800s)
    // Never trust frontend-provided duration values and never rely solely on character count.
    // Fail closed with VIDEO_DURATION_UNAVAILABLE if reliable timing metadata is absent/invalid.
    const effectiveMaxDurationSeconds = isGuestMode
      ? limits.maxGuestVideoDurationSeconds
      : limits.maxVideoDurationSeconds;
    const rawDuration = transcript.totalDurationSeconds;
    const durationInvalid =
      typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0;

    if (transcript.durationReliable === false || durationInvalid) {
      return errorResponse(
        req,
        422,
        'VIDEO_DURATION_UNAVAILABLE',
        DURATION_UNVERIFIED_MESSAGE,
        false,
        {},
        quotaSnapshot ? { quota: quotaSnapshot } : {}
      );
    }

    if (rawDuration > effectiveMaxDurationSeconds) {
      return errorResponse(
        req,
        422,
        'VIDEO_TOO_LONG',
        isGuestMode ? VIDEO_TOO_LONG_GUEST_MESSAGE : VIDEO_TOO_LONG_USER_MESSAGE,
        false,
        {},
        quotaSnapshot ? { quota: quotaSnapshot } : {}
      );
    }

    const safeDurationSeconds = Math.max(1, Math.ceil(rawDuration));

    // 5. Retrieve public metadata (title, channel, thumbnail)
    const metadata = await fetchMetadataImpl(
      validation.videoId,
      validation.canonicalUrl,
      safeDurationSeconds,
      transcript.language
    );

    // 6. Generate & validate grounded study notes via Gemini API
    const { notes, chunkCount, modelUsed, fallbackUsed } = await generateNotesImpl(
      metadata,
      transcript.segments
    );

    const { readingTime, timeSaved } = estimateReadingAndSavedTime(
      notes,
      metadata.durationSeconds
    );

    const responsePayload: GenerateNotesResponse = {
      success: true,
      meta: {
        ...metadata,
        readingTime,
        timeSaved,
        chunkCount,
        modelUsed,
        fallbackUsed,
        generatedAt: new Date().toISOString()
      },
      ...(quotaSnapshot ? { quota: quotaSnapshot } : {}),
      notes
    };

    return jsonResponse(req, responsePayload, 200);
  } catch (err) {
    if (err instanceof TranscriptServiceError || err instanceof GeminiServiceError) {
      return errorResponse(
        req,
        err.status,
        err.code,
        err.message,
        err.retryable,
        {},
        quotaSnapshot ? { quota: quotaSnapshot } : {}
      );
    }

    console.error('[generate-notes] Unexpected error:', err);
    return errorResponse(
      req,
      500,
      'INTERNAL_ERROR',
      'An unexpected server error occurred while generating study notes. Please try again.',
      true,
      {},
      quotaSnapshot ? { quota: quotaSnapshot } : {}
    );
  } finally {
    if (lockToken && verifiedUserId && persistentStore) {
      await persistentStore.releaseLock(verifiedUserId, lockToken).catch(() => {
        // Lock expires automatically via TTL if release fails
      });
    }
  }
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleGenerateNotesRequest(req));
}
