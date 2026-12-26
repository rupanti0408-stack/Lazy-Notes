/**
 * Lazy Notes — Persistent Rate Limiting, Concurrency Lock & Abuse Prevention Test Suite
 *
 * Run locally with Node.js:
 *   node --test tests/rate-limit.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import type { PersistentRateLimitStore } from '../supabase/functions/_shared/rate-limit.ts';
import { chunkTranscriptSegments } from '../supabase/functions/_shared/transcript.ts';
import { handleGenerateNotesRequest } from '../supabase/functions/generate-notes/index.ts';
import { handleValidateUrlRequest } from '../supabase/functions/validate-url/index.ts';
import { handleNotesCryptoRequest } from '../supabase/functions/notes-crypto/index.ts';

/**
 * Deterministic in-memory mirror of the PostgreSQL atomic RPCs (`consume_rate_limit`,
 * `acquire_generation_lock`, `release_generation_lock`, `get_generation_quota_status`).
 */
function createMockPersistentRateLimitStore() {
  const counters = new Map<string, number>();
  const locks = new Map<string, { token: string; expiresAt: number }>();

  const store: PersistentRateLimitStore = {
    async consume(subjectKey, endpoint, windowType, limit) {
      const key = `${subjectKey}|${endpoint}|${windowType}`;
      const current = counters.get(key) || 0;
      const windowSecs = windowType === 'minute' ? 60 : windowType === 'hour' ? 3600 : 86400;
      const resetAt = new Date(Date.now() + windowSecs * 1000).toISOString();

      if (current < limit) {
        const next = current + 1;
        counters.set(key, next);
        return {
          allowed: true,
          current_count: next,
          remaining: Math.max(0, limit - next),
          retry_after_seconds: 0,
          window_reset_at: resetAt
        };
      }
      return {
        allowed: false,
        current_count: current,
        remaining: 0,
        retry_after_seconds: windowSecs,
        window_reset_at: resetAt
      };
    },

    async acquireLock(userId, lockToken, ttlSeconds) {
      const now = Date.now();
      const existing = locks.get(userId);
      if (!existing || existing.expiresAt < now) {
        locks.set(userId, { token: lockToken, expiresAt: now + ttlSeconds * 1000 });
        return { acquired: true, retry_after_seconds: 0 };
      }
      return { acquired: false, retry_after_seconds: 15 };
    },

    async releaseLock(userId, lockToken) {
      const existing = locks.get(userId);
      if (existing && existing.token === lockToken) {
        locks.delete(userId);
      }
    },

    async getQuotaStatus(subjectKey, hourlyLimit, dailyLimit) {
      const hUsed = counters.get(`${subjectKey}|generate-notes|hour`) || 0;
      const dUsed = counters.get(`${subjectKey}|generate-notes|day`) || 0;
      return {
        hourly_used: hUsed,
        hourly_remaining: Math.max(0, hourlyLimit - hUsed),
        hourly_reset_at: new Date(Date.now() + 3600_000).toISOString(),
        daily_used: dUsed,
        daily_remaining: Math.max(0, dailyLimit - dUsed),
        daily_reset_at: new Date(Date.now() + 86400_000).toISOString()
      };
    }
  };

  return { store, counters, locks };
}

const MOCK_TRANSCRIPT = {
  segments: [{ index: 0, startSeconds: 0, durationSeconds: 10, text: 'Hello world' }],
  language: 'en',
  totalDurationSeconds: 600,
  totalCharacters: 20,
  provider: 'supadata'
};

const MOCK_META = {
  videoId: '8hly31xKli0',
  canonicalUrl: 'https://www.youtube.com/watch?v=8hly31xKli0',
  title: 'Algorithms',
  channel: 'CS',
  thumbnailUrl: 'https://img.youtube.com/vi/8hly31xKli0/hqdefault.jpg',
  durationSeconds: 600,
  formattedDuration: '10:00',
  language: 'en'
};

const MOCK_NOTES = {
  overview: 'Overview',
  summary: 'Summary',
  topics: [{ heading: 'T1', summary: 'S1', bullets: ['B1'] }],
  definitions: [],
  coreConcepts: [],
  keyTakeaways: ['K1'],
  quickRevisionPoints: [],
  importantTimestamps: []
};

test('1. generate-notes enforces hourly (5/hr) & daily quotas, returns Retry-After, and skips quota on invalid URL', async () => {
  const { store, counters } = createMockPersistentRateLimitStore();
  const verifyUser = async () => ({
    authenticated: true as const,
    user: { id: 'user-rl-1', email: 'u1@example.com' }
  });

  // Invalid URL -> 400 and 0 quota consumed
  const badRes = await handleGenerateNotesRequest(
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ url: 'https://example.com/not-youtube' })
    }),
    { verifyUser, rateLimitStore: store }
  );
  assert.equal(badRes.status, 400);
  assert.equal(counters.size, 0, 'Invalid URL must not consume quota');

  // 5 valid requests succeed with decreasing hourlyRemaining (4, 3, 2, 1, 0)
  for (let i = 0; i < 5; i++) {
    const res = await handleGenerateNotesRequest(
      new Request('http://localhost/generate-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
      }),
      {
        verifyUser,
        rateLimitStore: store,
        fetchTranscript: async () => MOCK_TRANSCRIPT,
        fetchMetadata: async () => MOCK_META,
        generateNotes: async () => ({
          notes: MOCK_NOTES,
          chunkCount: 1,
          modelUsed: 'gemini-flash-lite-latest',
          fallbackUsed: false
        })
      }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.quota.hourlyRemaining, 4 - i);
    assert.equal(body.quota.dailyRemaining, 14 - i);
  }

  // 6th request in same hour -> HTTP 429 RATE_LIMITED with Retry-After header
  const blockedRes = await handleGenerateNotesRequest(
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
    }),
    { verifyUser, rateLimitStore: store }
  );
  assert.equal(blockedRes.status, 429);
  assert.ok(Number(blockedRes.headers.get('retry-after')) > 0);
  const blockedBody = await blockedRes.json();
  assert.equal(blockedBody.code, 'RATE_LIMITED');
  assert.equal(blockedBody.quota.hourlyRemaining, 0);
});

test('2. Concurrent generation lock blocks duplicate simultaneous request (429) and expires safely', async () => {
  const { store, locks } = createMockPersistentRateLimitStore();
  const verifyUserA = async () => ({
    authenticated: true as const,
    user: { id: 'user-conc-a', email: 'a@example.com' }
  });

  // Simulate an active lock held by Tab 1
  locks.set('user-conc-a', { token: 'tab-1-token', expiresAt: Date.now() + 60_000 });

  const dupRes = await handleGenerateNotesRequest(
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
    }),
    { verifyUser: verifyUserA, rateLimitStore: store }
  );
  assert.equal(dupRes.status, 429);
  const dupBody = await dupRes.json();
  assert.equal(dupBody.code, 'CONCURRENT_REQUEST');

  // Expired lock (crashed worker) is safely reclaimed
  locks.set('user-conc-a', { token: 'stale-token', expiresAt: Date.now() - 1000 });
  const recoveredRes = await handleGenerateNotesRequest(
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
    }),
    {
      verifyUser: verifyUserA,
      rateLimitStore: store,
      fetchTranscript: async () => MOCK_TRANSCRIPT,
      fetchMetadata: async () => MOCK_META,
      generateNotes: async () => ({
        notes: MOCK_NOTES,
        chunkCount: 1,
        modelUsed: 'gemini-flash-lite-latest',
        fallbackUsed: false
      })
    }
  );
  assert.equal(recoveredRes.status, 200);
  assert.equal(locks.has('user-conc-a'), false, 'Lock must be released in finally block');
});

test('3. Tiered duration limits: Guest <= 120m (7200s), Auth <= 180m (10800s); unverified metadata returns accurate error; DB outage fails closed (503)', async () => {
  const EXPECTED_AUTH_MSG =
    'This video is a little too long! Please choose a video under or equal to 3 hours.';
  const EXPECTED_GUEST_MSG =
    'This video is a little too long for guest mode! Please choose a video under or equal to 2 hours, or sign in for up to 3 hours.';

  // 3a. Authenticated allowed durations: 120m, 120m+1s, 150m, 179m, and exact 180m (10800s)
  for (const [idx, seconds] of [7200, 7201, 9000, 10740, 10800].entries()) {
    const { store } = createMockPersistentRateLimitStore();
    const res = await handleGenerateNotesRequest(
      new Request('http://localhost/generate-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
      }),
      {
        verifyUser: async () => ({
          authenticated: true as const,
          user: { id: `user-dur-ok-${idx}`, email: 'dur@example.com' }
        }),
        rateLimitStore: store,
        fetchTranscript: async () => ({
          ...MOCK_TRANSCRIPT,
          totalDurationSeconds: seconds,
          durationReliable: true
        }),
        fetchMetadata: async (_id, _url, dur) => ({ ...MOCK_META, durationSeconds: dur }),
        generateNotes: async () => ({
          notes: MOCK_NOTES,
          chunkCount: 1,
          modelUsed: 'test',
          fallbackUsed: false
        })
      }
    );
    assert.equal(res.status, 200, `Expected authenticated ${seconds}s video to be allowed`);
  }

  // 3b. Guest user at exact 120m (7200s) succeeds; 120m + 1s (7201s) is rejected BEFORE Gemini
  {
    const { store } = createMockPersistentRateLimitStore();
    const guest120Res = await handleGenerateNotesRequest(
      new Request('http://localhost/generate-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0', guestMode: true })
      }),
      {
        rateLimitStore: store,
        fetchTranscript: async () => ({
          ...MOCK_TRANSCRIPT,
          totalDurationSeconds: 7200,
          durationReliable: true
        }),
        fetchMetadata: async (_id, _url, dur) => ({ ...MOCK_META, durationSeconds: dur }),
        generateNotes: async () => ({
          notes: MOCK_NOTES,
          chunkCount: 1,
          modelUsed: 'test',
          fallbackUsed: false
        })
      }
    );
    assert.equal(guest120Res.status, 200, 'Guest user must be allowed exact 120-min video');

    let guestGeminiCalled = false;
    const { store: guestOverStore } = createMockPersistentRateLimitStore();
    const guestOverRes = await handleGenerateNotesRequest(
      new Request('http://localhost/generate-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.78' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0', guestMode: true })
      }),
      {
        rateLimitStore: guestOverStore,
        fetchTranscript: async () => ({
          ...MOCK_TRANSCRIPT,
          totalDurationSeconds: 7201,
          durationReliable: true
        }),
        fetchMetadata: async () => MOCK_META,
        generateNotes: async () => {
          guestGeminiCalled = true;
          return { notes: MOCK_NOTES, chunkCount: 1, modelUsed: 'test', fallbackUsed: false };
        }
      }
    );
    assert.equal(guestOverRes.status, 422, 'Guest 120m+1s must be rejected');
    const guestOverBody = await guestOverRes.json();
    assert.equal(guestOverBody.code, 'VIDEO_TOO_LONG');
    assert.equal(guestOverBody.error, EXPECTED_GUEST_MSG);
    assert.equal(guestGeminiCalled, false);
  }

  // 3c. Authenticated 180m + 1s (10801s) rejected BEFORE calling Gemini, ignoring forged frontend duration
  {
    const { store } = createMockPersistentRateLimitStore();
    let geminiCalled = false;
    const longRes = await handleGenerateNotesRequest(
      new Request('http://localhost/generate-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
        body: JSON.stringify({
          url: 'https://www.youtube.com/watch?v=8hly31xKli0',
          durationSeconds: 300 // Forged client value must be ignored
        })
      }),
      {
        verifyUser: async () => ({
          authenticated: true as const,
          user: { id: 'user-dur-10801', email: 'dur@example.com' }
        }),
        rateLimitStore: store,
        fetchTranscript: async () => ({
          ...MOCK_TRANSCRIPT,
          totalDurationSeconds: 10801,
          durationReliable: true
        }),
        fetchMetadata: async () => MOCK_META,
        generateNotes: async () => {
          geminiCalled = true;
          return { notes: MOCK_NOTES, chunkCount: 1, modelUsed: 'test', fallbackUsed: false };
        }
      }
    );
    assert.equal(longRes.status, 422, '10801s must be rejected');
    const longBody = await longRes.json();
    assert.equal(longBody.code, 'VIDEO_TOO_LONG');
    assert.equal(longBody.error, EXPECTED_AUTH_MSG);
    assert.equal(geminiCalled, false, 'Gemini must not be invoked for videos > 180 minutes');
  }

  // 3d. Unavailable or invalid duration metadata MUST fail closed with 422 VIDEO_DURATION_UNAVAILABLE before Gemini
  for (const [idx, badCase] of [
    { label: 'normal transcript, unreliable flag', totalDurationSeconds: 120, totalCharacters: 1800, durationReliable: false },
    { label: 'oversized transcript, unreliable flag', totalDurationSeconds: 5000, totalCharacters: 265_000, durationReliable: false },
    { label: 'zero duration', totalDurationSeconds: 0, totalCharacters: 1800, durationReliable: true },
    { label: 'negative duration', totalDurationSeconds: -10, totalCharacters: 1800, durationReliable: true },
    { label: 'NaN duration', totalDurationSeconds: Number.NaN, totalCharacters: 1800, durationReliable: true }
  ].entries()) {
    const { store } = createMockPersistentRateLimitStore();
    let geminiCalledUnverified = false;
    const res = await handleGenerateNotesRequest(
      new Request('http://localhost/generate-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
      }),
      {
        verifyUser: async () => ({
          authenticated: true as const,
          user: { id: `user-dur-unrel-${idx}`, email: 'dur@example.com' }
        }),
        rateLimitStore: store,
        fetchTranscript: async () => ({
          ...MOCK_TRANSCRIPT,
          totalDurationSeconds: badCase.totalDurationSeconds,
          totalCharacters: badCase.totalCharacters,
          durationReliable: badCase.durationReliable
        }),
        fetchMetadata: async () => MOCK_META,
        generateNotes: async () => {
          geminiCalledUnverified = true;
          return { notes: MOCK_NOTES, chunkCount: 1, modelUsed: 'test', fallbackUsed: false };
        }
      }
    );
    assert.equal(res.status, 422, `${badCase.label} must return 422`);
    const body = await res.json();
    assert.equal(body.code, 'VIDEO_DURATION_UNAVAILABLE', `${badCase.label} must return VIDEO_DURATION_UNAVAILABLE`);
    assert.equal(geminiCalledUnverified, false, `${badCase.label} must never call Gemini`);
  }

  // 3e. Unusually large 120-min transcript: boundary-aware chunking covers 100% of segments & timestamps
  {
    const largeSegments = Array.from({ length: 1440 }, (_, i) => ({
      index: i,
      startSeconds: i * 5, // 0s to 7195s (119m 55s)
      durationSeconds: i % 120 === 119 ? 2 : 5, // Natural 3s topic pause every 10 minutes
      text: `Lecture concept ${i}: Thermodynamics and quantum states explained thoroughly.`
    }));
    const chunks = chunkTranscriptSegments(largeSegments, 45_000, 3);
    assert.ok(chunks.length >= 2 && chunks.length <= 6, `Expected 2-6 chunks, got ${chunks.length}`);
    assert.equal(chunks[0][0].index, 0);
    assert.equal(chunks[0][0].startSeconds, 0);
    const lastChunk = chunks[chunks.length - 1];
    const lastSeg = lastChunk[lastChunk.length - 1];
    assert.equal(lastSeg.index, 1439, 'Must cover final segment with zero silent truncation');
    assert.equal(lastSeg.startSeconds, 7195, 'Must preserve exact original video timestamp');
  }

  // 3f. Fail-closed when rateLimitStore is null (storage unavailable)
  const failClosedRes = await handleGenerateNotesRequest(
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0' })
    }),
    {
      verifyUser: async () => ({
        authenticated: true as const,
        user: { id: 'user-dur-failclosed', email: 'dur@example.com' }
      }),
      rateLimitStore: null
    }
  );
  assert.equal(failClosedRes.status, 503);
  assert.equal((await failClosedRes.json()).code, 'SERVICE_UNAVAILABLE');
});

test('4. validate-url (20/min) & notes-crypto get-quota work cleanly with persistent rate-limit store', async () => {
  const { store } = createMockPersistentRateLimitStore();

  for (let i = 0; i < 20; i++) {
    const r = await handleValidateUrlRequest(
      new Request('http://localhost/validate-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ url: 'https://youtu.be/8hly31xKli0' })
      }),
      { rateLimitStore: store }
    );
    assert.equal(r.status, 200);
  }

  // 21st request in same minute -> 429
  const blocked = await handleValidateUrlRequest(
    new Request('http://localhost/validate-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
      body: JSON.stringify({ url: 'https://youtu.be/8hly31xKli0' })
    }),
    { rateLimitStore: store }
  );
  assert.equal(blocked.status, 429);

  // notes-crypto get-quota returns accurate remaining quota
  const quotaRes = await handleNotesCryptoRequest(
    new Request('http://localhost/notes-crypto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ action: 'get-quota' })
    }),
    {
      verifyUser: async () => ({ authenticated: true, user: { id: 'user-q-1', email: 'q@example.com' } }),
      rateLimitStore: store
    }
  );
  assert.equal(quotaRes.status, 200);
  const quotaJson = await quotaRes.json();
  assert.equal(quotaJson.quota.hourlyLimit, 5);
  assert.equal(quotaJson.quota.hourlyRemaining, 5);
  assert.equal(quotaJson.quota.dailyLimit, 15);
  assert.equal(quotaJson.quota.dailyRemaining, 15);
});

test('5. Guest trial allows 1 free generation per hashed IP, blocks 2nd with 429 GUEST_LIMIT_REACHED, and keeps invalid JWT at 401', async () => {
  const { store } = createMockPersistentRateLimitStore();
  const makeGuestReq = (ip: string) =>
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0', guestMode: true })
    });

  const deps = {
    rateLimitStore: store,
    fetchTranscript: async () => MOCK_TRANSCRIPT,
    fetchMetadata: async () => MOCK_META,
    generateNotes: async () => ({ notes: MOCK_NOTES, chunkCount: 1, modelUsed: 'gemini-3.5-flash-lite', fallbackUsed: false })
  };

  // 1st guest request -> 200
  const first = await handleGenerateNotesRequest(makeGuestReq('198.51.100.42'), deps);
  assert.equal(first.status, 200);

  // 2nd guest request from same IP -> 429 GUEST_LIMIT_REACHED
  const second = await handleGenerateNotesRequest(makeGuestReq('198.51.100.42'), deps);
  assert.equal(second.status, 429);
  assert.equal((await second.json()).code, 'GUEST_LIMIT_REACHED');

  // Invalid Authorization header with guestMode: true must still be rejected with 401
  const badAuth = await handleGenerateNotesRequest(
    new Request('http://localhost/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid.jwt' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=8hly31xKli0', guestMode: true })
    }),
    {
      ...deps,
      verifyUser: async () => ({ authenticated: false as const, status: 401, error: 'Invalid token' })
    }
  );
  assert.equal(badAuth.status, 401);
});
