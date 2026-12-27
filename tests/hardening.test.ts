/**
 * Lazy Notes — Security Hardening Verification Suite (Phase E)
 * Run with: node --test tests/hardening.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseJsonBodyWithLimit, resetRateLimitStoreForTests } from '../supabase/functions/_shared/rate-limit.ts';
import { buildCorsHeaders, errorResponse } from '../supabase/functions/_shared/cors.ts';
import { verifyAuthenticatedUser } from '../supabase/functions/_shared/auth.ts';
import {
  handleDeleteAccountRequest,
  type DeleteAccountAdapter
} from '../supabase/functions/delete-account/index.ts';

const WORKSPACE_ROOT = path.resolve(process.cwd());

function createNoopDeleteAdapter(): DeleteAccountAdapter {
  return {
    async verifyPassword() {
      return true;
    },
    async deleteAuthUser() {},
    async cleanupDeletedUserArtifacts() {
      return {
        apiUsageDeleted: 0,
        remainingNotes: 0,
        remainingKeys: 0,
        remainingProfiles: 0,
        remainingLocks: 0
      };
    }
  };
}

test('H-4: parseJsonBodyWithLimit rejects missing or non-JSON Content-Type with 415', async () => {
  const plainReq = new Request('http://localhost/validate-url', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
  });
  const res1 = await parseJsonBodyWithLimit(plainReq);
  assert.equal(res1.ok, false);
  if (!res1.ok) {
    assert.equal(res1.status, 415);
    assert.equal(res1.code, 'UNSUPPORTED_MEDIA_TYPE');
  }

  const missingReq = new Request('http://localhost/validate-url', {
    method: 'POST',
    body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
  });
  const res2 = await parseJsonBodyWithLimit(missingReq);
  assert.equal(res2.ok, false);
  if (!res2.ok) {
    assert.equal(res2.status, 415);
    assert.equal(res2.code, 'UNSUPPORTED_MEDIA_TYPE');
  }

  const validCharsetReq = new Request('http://localhost/validate-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
  });
  const res3 = await parseJsonBodyWithLimit<{ url: string }>(validCharsetReq);
  assert.equal(res3.ok, true);
});

test('H-4: parseJsonBodyWithLimit rejects prototype-pollution keys at top-level and nested objects', async () => {
  const topLevelReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"action":"list-notes","__proto__":{"isAdmin":true}}'
  });
  const res1 = await parseJsonBodyWithLimit(topLevelReq);
  assert.equal(res1.ok, false);
  if (!res1.ok) {
    assert.equal(res1.status, 400);
    assert.equal(res1.code, 'INVALID_JSON');
  }

  const nestedReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"action":"save-note","payload":{"constructor":{"prototype":{"polluted":1}}}}'
  });
  const res2 = await parseJsonBodyWithLimit(nestedReq);
  assert.equal(res2.ok, false);
  if (!res2.ok) {
    assert.equal(res2.status, 400);
    assert.equal(res2.code, 'INVALID_JSON');
  }
});

test('H-5: buildCorsHeaders includes Referrer-Policy: no-referrer and errorResponse emits sanitized security log', async () => {
  const req = new Request('https://codwatyyfesuzsixfjtk.supabase.co/functions/v1/notes-crypto', {
    method: 'POST',
    headers: {
      Origin: 'http://localhost:8000',
      Authorization: 'Bearer super-secret-jwt-should-never-be-logged'
    }
  });

  const headers = buildCorsHeaders(req);
  assert.equal(headers['Referrer-Policy'], 'no-referrer');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Cache-Control'], 'no-store');

  const capturedLogs: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    capturedLogs.push(args.map(String).join(' '));
  };
  try {
    const resp = errorResponse(req, 401, 'UNAUTHORIZED', 'Invalid session', false);
    assert.equal(resp.status, 401);
  } finally {
    console.warn = origWarn;
  }

  assert.equal(capturedLogs.length, 1);
  const parsedLog = JSON.parse(capturedLogs[0]);
  assert.equal(parsedLog.service, 'lazy-notes-security');
  assert.equal(parsedLog.event, 'auth_failure');
  assert.equal(parsedLog.status, 401);
  assert.equal(parsedLog.code, 'UNAUTHORIZED');
  assert.equal(capturedLogs[0].includes('super-secret-jwt'), false);
});

test('H-6: verifyAuthenticatedUser extracts lastSignInAt and delete-account enforces 15-min freshness for OAuth users', async () => {
  resetRateLimitStoreForTests();

  const nowMs = Date.parse('2026-12-06T12:00:00.000Z');
  const staleSignIn = '2026-12-06T11:30:00.000Z'; // 30 minutes ago (> 15 min)
  const freshSignIn = '2026-12-06T11:55:00.000Z'; // 5 minutes ago (< 15 min)

  // Verify auth.ts parses last_sign_in_at
  const authCheck = await verifyAuthenticatedUser(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-token', apikey: 'sb_publishable_test' }
    }),
    {
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'sb_publishable_test',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            id: 'user-oauth-1',
            email: 'oauth@example.com',
            last_sign_in_at: staleSignIn
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    }
  );
  assert.equal(authCheck.authenticated, true);
  if (authCheck.authenticated) {
    assert.equal(authCheck.user.lastSignInAt, staleSignIn);
  }

  // Stale OAuth session -> rejected with 401
  const staleReq = new Request('http://localhost/delete-account', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer fake-token'
    },
    body: JSON.stringify({ confirmation: 'DELETE' })
  });
  const staleRes = await handleDeleteAccountRequest(staleReq, {
    now: nowMs,
    verifyUser: async () => ({
      authenticated: true,
      user: { id: 'user-oauth-stale', email: 'stale@example.com', lastSignInAt: staleSignIn }
    }),
    adapter: createNoopDeleteAdapter()
  });
  assert.equal(staleRes.status, 401);
  const staleBody = await staleRes.json();
  assert.equal(staleBody.code, 'UNAUTHORIZED');

  // Fresh OAuth session -> succeeds with 200
  const freshReq = new Request('http://localhost/delete-account', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer fake-token'
    },
    body: JSON.stringify({ confirmation: 'DELETE' })
  });
  const freshRes = await handleDeleteAccountRequest(freshReq, {
    now: nowMs,
    verifyUser: async () => ({
      authenticated: true,
      user: { id: 'user-oauth-fresh', email: 'fresh@example.com', lastSignInAt: freshSignIn }
    }),
    adapter: createNoopDeleteAdapter()
  });
  assert.equal(freshRes.status, 200);
  const freshBody = await freshRes.json();
  assert.equal(freshBody.deleted, true);
});

test('H-1 & H-2: HTML pages have CSP, pinned CDN scripts with SHA-384 SRI, and deployment security configs exist', () => {
  const indexHtml = fs.readFileSync(path.join(WORKSPACE_ROOT, 'index.html'), 'utf8');
  const generateHtml = fs.readFileSync(path.join(WORKSPACE_ROOT, 'generate.html'), 'utf8');

  // CSP & Referrer-Policy meta tags
  assert.match(indexHtml, /http-equiv="Content-Security-Policy"/i);
  assert.match(indexHtml, /name="referrer"\s+content="strict-origin-when-cross-origin"/i);
  assert.match(generateHtml, /http-equiv="Content-Security-Policy"/i);

  // Pinned CDN scripts with SHA-384 SRI + crossorigin="anonymous"
  assert.match(
    indexHtml,
    /@supabase\/supabase-js@2\.49\.4\/dist\/umd\/supabase\.min\.js"[\s\S]*?integrity="sha384-[A-Za-z0-9+/=]+"[\s\S]*?crossorigin="anonymous"/
  );
  // Local lazy-pdf dependencies loaded on demand in required order via lazy-deps.js (no external jsPDF CDN)
  const lazyDepsJs = fs.readFileSync(path.join(WORKSPACE_ROOT, 'js/shared/lazy-deps.js'), 'utf8');
  assert.match(generateHtml, /js\/shared\/lazy-deps\.js(?:\?v=\d+)?"[\s\S]*?js\/shared\/pdf-adapter\.js(?:\?v=\d+)?"/);
  assert.match(
    lazyDepsJs,
    /lazy-pdf\/jspdf\.umd\.min\.js[\s\S]*?ensureMathJaxReady\(\)[\s\S]*?lazy-pdf\/lazy-notes-pdf\.js(?:\?v=\d+)?/
  );
  assert.match(
    lazyDepsJs,
    /lazy-pdf\/math-config\.js[\s\S]*?lazy-pdf\/tex-svg\.js/
  );
  assert.doesNotMatch(generateHtml, /cdn\.jsdelivr\.net\/npm\/jspdf/i);
  assert.doesNotMatch(lazyDepsJs, /cdn\.jsdelivr\.net\/npm\/jspdf/i);

  // Static deployment security header & exclusion files
  const vercelJson = JSON.parse(fs.readFileSync(path.join(WORKSPACE_ROOT, 'vercel.json'), 'utf8'));
  assert.ok(Array.isArray(vercelJson.headers) && vercelJson.headers.length > 0);
  const headerKeys = vercelJson.headers[0].headers.map((h: { key: string }) => h.key.toLowerCase());
  assert.ok(headerKeys.includes('strict-transport-security'));
  assert.ok(headerKeys.includes('x-content-type-options'));
  assert.ok(headerKeys.includes('x-frame-options'));
  assert.ok(headerKeys.includes('content-security-policy'));

  const vercelIgnore = fs.readFileSync(path.join(WORKSPACE_ROOT, '.vercelignore'), 'utf8');
  assert.match(vercelIgnore, /^supabase\/?$/m);
  assert.match(vercelIgnore, /^tests\/?$/m);

  const netlifyHeaders = fs.readFileSync(path.join(WORKSPACE_ROOT, '_headers'), 'utf8');
  assert.match(netlifyHeaders, /Strict-Transport-Security:/i);
  assert.match(netlifyHeaders, /frame-ancestors 'none'/i);
});
