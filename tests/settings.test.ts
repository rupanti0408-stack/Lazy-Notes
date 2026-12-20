/**
 * Lazy Notes — Account Settings & delete-account Security Test Suite
 *
 * Run locally with Node.js:
 *   node --test tests/settings.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  handleDeleteAccountRequest,
  type DeleteAccountAdapter
} from '../supabase/functions/delete-account/index.ts';
import { resetRateLimitStoreForTests } from '../supabase/functions/_shared/rate-limit.ts';

function createMockDeleteAdapter(overrides: Partial<DeleteAccountAdapter> = {}) {
  const calls: string[] = [];
  const adapter: DeleteAccountAdapter = {
    async verifyPassword(_email, password) {
      calls.push('verifyPassword');
      return password === 'correct-password';
    },
    async deleteAuthUser(userId) {
      calls.push(`deleteAuthUser:${userId}`);
    },
    async cleanupDeletedUserArtifacts(userId) {
      calls.push(`cleanupDeletedUserArtifacts:${userId}`);
      return {
        apiUsageDeleted: 1,
        remainingNotes: 0,
        remainingKeys: 0,
        remainingProfiles: 0,
        remainingLocks: 0
      };
    },
    ...overrides
  };
  return { adapter, calls };
}

test('1. delete-account rejects unauthenticated, untrusted-origin, bad confirmation & wrong password', async () => {
  resetRateLimitStoreForTests();
  const { adapter, calls } = createMockDeleteAdapter();
  const verifyUser = async () => ({
    authenticated: true as const,
    user: { id: 'user-del-1', email: 'del@example.com' }
  });

  // Unauthenticated (no token)
  const unauthRes = await handleDeleteAccountRequest(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: 'DELETE' })
    }),
    { adapter }
  );
  assert.equal(unauthRes.status, 401);

  // Untrusted origin (403)
  const badOriginRes = await handleDeleteAccountRequest(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: 'DELETE' })
    }),
    { verifyUser, adapter }
  );
  assert.equal(badOriginRes.status, 403);

  // Wrong confirmation text (400)
  const badConfirmRes = await handleDeleteAccountRequest(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ confirmation: 'delete' })
    }),
    { verifyUser, adapter }
  );
  assert.equal(badConfirmRes.status, 400);

  // Wrong current password (401)
  const badPassRes = await handleDeleteAccountRequest(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ confirmation: 'DELETE', currentPassword: 'wrong-password' })
    }),
    { verifyUser, adapter }
  );
  assert.equal(badPassRes.status, 401);
  assert.deepEqual(calls, ['verifyPassword'], 'No deletion steps may run on bad password');
});

test('2. delete-account deletes strictly verified userId in safe cascade order & handles partial failure', async () => {
  resetRateLimitStoreForTests();
  const verifyUser = async () => ({
    authenticated: true as const,
    user: { id: 'verified-user-42', email: 'verified@example.com' }
  });

  // Full success — ignores any spoofed userId in body
  const { adapter, calls } = createMockDeleteAdapter();
  const okRes = await handleDeleteAccountRequest(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({
        confirmation: 'DELETE',
        currentPassword: 'correct-password',
        userId: 'victim-user-999'
      })
    }),
    { verifyUser, adapter }
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.deleted, true);
  assert.ok(typeof okJson.correlationId === 'string' && okJson.correlationId.length > 0);
  assert.deepEqual(calls, [
    'verifyPassword',
    'deleteAuthUser:verified-user-42',
    'cleanupDeletedUserArtifacts:verified-user-42'
  ]);

  // Auth deletion failure halts cleanly without running post-cleanup (zero partial deletion)
  const { adapter: failingAdapter, calls: failCalls } = createMockDeleteAdapter({
    async deleteAuthUser() {
      failCalls.push('deleteAuthUser:FAILED');
      throw new Error('Upstream Auth Admin 503');
    }
  });
  const failRes = await handleDeleteAccountRequest(
    new Request('http://localhost/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt' },
      body: JSON.stringify({ confirmation: 'DELETE' })
    }),
    { verifyUser, adapter: failingAdapter }
  );
  assert.equal(failRes.status, 500);
  assert.equal(
    failCalls.some((c) => c.startsWith('cleanupDeletedUserArtifacts')),
    false,
    'Must not run post-cleanup if auth.users deletion fails'
  );
});

test('3. Frontend settings-page.js DOM bindings, XSS safety & zero web-storage/secret leaks', () => {
  const html = fs.readFileSync('settings.html', 'utf8');
  const settingsJs = fs.readFileSync('js/pages/settings-page.js', 'utf8');
  const codeNoComments = settingsJs.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

  const ids = [...settingsJs.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
  const missing = ids.filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missing, [], `Missing DOM IDs for settings-page.js: ${missing.join(', ')}`);

  assert.equal(/innerHTML/i.test(codeNoComments), false, 'settings-page.js must never use innerHTML');
  assert.equal(/localStorage|sessionStorage|indexedDB/i.test(codeNoComments), false);
  assert.equal(/service_role|LAZY_NOTES_KEK/i.test(codeNoComments), false);
});
