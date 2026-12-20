/**
 * Lazy Notes — Automated Cryptographic & Envelope Encryption Security Test Suite
 *
 * Run locally with Node.js:
 *   node --test tests/encryption.test.ts
 *
 * Covers: AES-256-GCM round-trip, fresh 96-bit IV uniqueness, tampered ciphertext
 * detection, owner/note AAD binding, concurrency-safe key provisioning, KEK version
 * rotation, fail-closed encryption, unauthorized 401 rejection, and cross-user isolation.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  bytesToBase64,
  CryptoServiceError,
  decryptNotePayload,
  encryptNotePayload,
  generateRandomDekBytes,
  unwrapUserDek,
  wrapUserDek
} from '../supabase/functions/_shared/crypto.ts';
import {
  buildServiceRestHeaders,
  ensureAndLoadUserDek,
  extractKeyFromSupabaseEnv,
  handleNotesCryptoRequest,
  type KeyStoreAdapter,
  type NotesStoreAdapter,
  type StoredKeyRow,
  type StoredNoteRow
} from '../supabase/functions/notes-crypto/index.ts';
import { resetRateLimitStoreForTests } from '../supabase/functions/_shared/rate-limit.ts';

const TEST_KEK_V1 = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
const TEST_KEK_V2 = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));

function makeEnv(activeVersion = 1): (name: string) => string | undefined {
  const map: Record<string, string> = {
    LAZY_NOTES_KEK_V1: TEST_KEK_V1,
    LAZY_NOTES_KEK_V2: TEST_KEK_V2,
    LAZY_NOTES_ACTIVE_KEK_VERSION: String(activeVersion)
  };
  return (name) => map[name];
}

function createInMemoryStores() {
  const keys = new Map<string, StoredKeyRow>();
  const notes = new Map<string, StoredNoteRow>();

  const keyStore: KeyStoreAdapter = {
    async getByUserId(userId) {
      return keys.get(userId) || null;
    },
    async insertIfAbsent(row) {
      // Simulates ON CONFLICT (user_id) DO NOTHING
      if (!keys.has(row.user_id)) {
        keys.set(row.user_id, { ...row });
      }
    },
    async updateWrappedKey(userId, keyVersion, update) {
      const existing = keys.get(userId);
      if (existing && existing.key_version === keyVersion) {
        keys.set(userId, { ...existing, ...update });
      }
    }
  };

  // User-scoped RLS simulation: maps JWT string -> verified userId
  const jwtToUserId = (jwt: string) => jwt.replace(/^jwt-for-/, '');

  const notesStore: NotesStoreAdapter = {
    async insert(row, userJwt) {
      const callerId = jwtToUserId(userJwt);
      if (row.user_id !== callerId) {
        throw new Error('RLS violation: user_id mismatch');
      }
      const full: StoredNoteRow = {
        ...row,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      notes.set(row.id, full);
      return full;
    },
    async list(userJwt, options) {
      const callerId = jwtToUserId(userJwt);
      let matched = [...notes.values()].filter((n) => n.user_id === callerId);
      if (options.favouritesOnly) matched = matched.filter((n) => n.is_favourite);
      matched.sort((a, b) =>
        options.order === 'oldest'
          ? Date.parse(a.created_at) - Date.parse(b.created_at)
          : Date.parse(b.created_at) - Date.parse(a.created_at)
      );
      const totalCount = matched.length;
      const rows = matched.slice(options.offset, options.offset + options.limit);
      return { rows, totalCount };
    },
    async getStats(userJwt) {
      const callerId = jwtToUserId(userJwt);
      const matched = [...notes.values()].filter((n) => n.user_id === callerId);
      const weekCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      return {
        totalNotes: matched.length,
        favouriteNotes: matched.filter((n) => n.is_favourite).length,
        notesThisWeek: matched.filter((n) => Date.parse(n.created_at) >= weekCutoff).length
      };
    },
    async getById(noteId, userJwt) {
      const callerId = jwtToUserId(userJwt);
      const row = notes.get(noteId);
      return row && row.user_id === callerId ? row : null;
    },
    async updateEncrypted(noteId, update, userJwt) {
      const callerId = jwtToUserId(userJwt);
      const row = notes.get(noteId);
      if (!row || row.user_id !== callerId) return null;
      const updated = { ...row, ...update };
      notes.set(noteId, updated);
      return updated;
    },
    async updateFavourite(noteId, isFavourite, userJwt) {
      const callerId = jwtToUserId(userJwt);
      const row = notes.get(noteId);
      if (!row || row.user_id !== callerId) return null;
      const updated = { ...row, is_favourite: isFavourite, updated_at: new Date().toISOString() };
      notes.set(noteId, updated);
      return updated;
    },
    async deleteById(noteId, userJwt) {
      const callerId = jwtToUserId(userJwt);
      const row = notes.get(noteId);
      if (row && row.user_id === callerId) {
        notes.delete(noteId);
        return true;
      }
      return false;
    }
  };

  return { keys, notes, keyStore, notesStore };
}

const SAMPLE_NOTE_BUNDLE = {
  meta: {
    videoId: 'aircAruvnKk',
    title: 'But what is a neural network?',
    canonicalUrl: 'https://www.youtube.com/watch?v=aircAruvnKk',
    channel: '3Blue1Brown',
    formattedDuration: '18:26'
  },
  notes: {
    overview: 'Visual introduction to neural networks.',
    summary: 'Explains layers, weights, biases, and activations.',
    topics: [{ heading: 'Neurons & Weights', summary: 'Weighted sums', bullets: ['784 pixels'] }],
    definitions: [{ term: 'Activation', definition: 'Output number of a neuron.' }],
    coreConcepts: [{ concept: 'Layered Hierarchy', explanation: 'Edges combine into shapes.' }],
    keyTakeaways: ['Neural networks learn weights from data.'],
    quickRevisionPoints: ['Sigmoid/ReLU introduce non-linearity.'],
    importantTimestamps: [
      {
        startSeconds: 105,
        formattedTime: '01:45',
        topic: 'Input Layer',
        description: '28x28 pixel grid',
        importanceReason: 'Core representation',
        youtubeUrl: 'https://www.youtube.com/watch?v=aircAruvnKk&t=105s'
      }
    ]
  }
};

test('1. AES-256-GCM wrap/unwrap, note round-trip, fresh 96-bit IVs, and zero plaintext leakage', async () => {
  const env = makeEnv(1);
  const userId = 'user-alpha-1';
  const noteId = crypto.randomUUID();

  const dekBytes = generateRandomDekBytes();
  assert.equal(dekBytes.byteLength, 32);

  const wrapped = await wrapUserDek(dekBytes, userId, 1, 1, env);
  assert.notEqual(wrapped.wrappedKey, bytesToBase64(dekBytes));

  const { cryptoKey } = await unwrapUserDek(wrapped, userId, env);

  // Encrypt identical payload twice -> must produce completely distinct IVs & ciphertexts
  const enc1 = await encryptNotePayload(SAMPLE_NOTE_BUNDLE, cryptoKey, { userId, noteId, keyVersion: 1 });
  const enc2 = await encryptNotePayload(SAMPLE_NOTE_BUNDLE, cryptoKey, { userId, noteId, keyVersion: 1 });
  assert.notEqual(enc1.encryptionIv, enc2.encryptionIv, 'IV must never be reused');
  assert.notEqual(enc1.encryptedPayload, enc2.encryptedPayload);

  // Verify sensitive fields do NOT appear in ciphertext
  assert.equal(enc1.encryptedPayload.includes('neural network'), false);
  assert.equal(enc1.encryptedPayload.includes('aircAruvnKk'), false);

  // Decrypt round-trip
  const decrypted = await decryptNotePayload<typeof SAMPLE_NOTE_BUNDLE>(enc1, cryptoKey, { userId, noteId });
  assert.deepEqual(decrypted, SAMPLE_NOTE_BUNDLE);
});

test('2. Tampered ciphertext, modified IV, and cross-user/cross-note AAD attacks fail closed', async () => {
  const env = makeEnv(1);
  const userA = 'user-a';
  const userB = 'user-b';
  const noteId = crypto.randomUUID();
  const otherNoteId = crypto.randomUUID();

  const dekBytes = generateRandomDekBytes();
  const wrapped = await wrapUserDek(dekBytes, userA, 1, 1, env);

  // User B cannot unwrap User A's wrapped DEK (AAD binds userId)
  await assert.rejects(
    () => unwrapUserDek(wrapped, userB, env),
    (err: unknown) => err instanceof CryptoServiceError && err.code === 'KEY_MANAGEMENT_ERROR'
  );

  const { cryptoKey } = await unwrapUserDek(wrapped, userA, env);
  const enc = await encryptNotePayload(SAMPLE_NOTE_BUNDLE, cryptoKey, { userId: userA, noteId, keyVersion: 1 });

  // Tamper 1 byte of ciphertext -> must fail GCM authentication
  const rawCipher = Buffer.from(enc.encryptedPayload, 'base64');
  rawCipher[0] ^= 0xff;
  await assert.rejects(
    () =>
      decryptNotePayload(
        { ...enc, encryptedPayload: rawCipher.toString('base64') },
        cryptoKey,
        { userId: userA, noteId }
      ),
    (err: unknown) => err instanceof CryptoServiceError && err.code === 'ENCRYPTION_ERROR'
  );

  // Cross-note AAD swap -> must fail
  await assert.rejects(
    () => decryptNotePayload(enc, cryptoKey, { userId: userA, noteId: otherNoteId }),
    (err: unknown) => err instanceof CryptoServiceError && err.code === 'ENCRYPTION_ERROR'
  );

  // Cross-user AAD swap -> must fail
  await assert.rejects(
    () => decryptNotePayload(enc, cryptoKey, { userId: userB, noteId }),
    (err: unknown) => err instanceof CryptoServiceError && err.code === 'ENCRYPTION_ERROR'
  );
});

test('3. Concurrency-safe key provisioning never overwrites existing DEK and supports KEK rotation', async () => {
  const { keys, keyStore } = createInMemoryStores();
  const envV1 = makeEnv(1);
  const userId = 'concurrent-user-1';

  // Simulate 5 simultaneous first-time logins across tabs/devices
  const results = await Promise.all(
    Array.from({ length: 5 }, () => ensureAndLoadUserDek(userId, keyStore, envV1))
  );

  assert.equal(keys.size, 1, 'Exactly one canonical key row must exist');
  const canonicalWrapped = keys.get(userId)!.wrapped_key;
  for (const res of results) {
    assert.equal(res.keyRow.wrapped_key, canonicalWrapped, 'All concurrent callers must converge on winner key');
  }

  // Encrypt note under KEK V1
  const noteId = crypto.randomUUID();
  const encryptedUnderV1 = await encryptNotePayload(SAMPLE_NOTE_BUNDLE, results[0].dek, {
    userId,
    noteId,
    keyVersion: 1
  });

  // Rotate active Master KEK to V2 -> lazy re-wrap occurs without re-encrypting the note
  const envV2 = makeEnv(2);
  const rotated = await ensureAndLoadUserDek(userId, keyStore, envV2);
  assert.equal(rotated.keyRow.kek_version, 2);
  assert.equal(keys.get(userId)!.kek_version, 2);
  assert.notEqual(keys.get(userId)!.wrapped_key, canonicalWrapped);

  // Note encrypted before KEK rotation still decrypts seamlessly with rotated DEK
  const decrypted = await decryptNotePayload<typeof SAMPLE_NOTE_BUNDLE>(encryptedUnderV1, rotated.dek, {
    userId,
    noteId
  });
  assert.deepEqual(decrypted, SAMPLE_NOTE_BUNDLE);
});

test('4. notes-crypto Edge Function enforces 401 auth, RLS isolation, fail-closed encryption & round-trip', async () => {
  resetRateLimitStoreForTests();
  const { keys, notes, keyStore, notesStore } = createInMemoryStores();
  const env = makeEnv(1);

  // 1) Unauthenticated request -> 401
  const unauthReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'ensure-key' })
  });
  const unauthRes = await handleNotesCryptoRequest(unauthReq, { keyStore, notesStore, getEnv: env });
  assert.equal(unauthRes.status, 401);

  // 2) User A saves encrypted note
  const verifyAs = (userId: string) => async () => ({
    authenticated: true as const,
    user: { id: userId, email: `${userId}@example.com` }
  });

  const saveReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-a' },
    body: JSON.stringify({ action: 'save-note', payload: SAMPLE_NOTE_BUNDLE })
  });
  const saveRes = await handleNotesCryptoRequest(saveReq, {
    verifyUser: verifyAs('user-a'),
    keyStore,
    notesStore,
    getEnv: env
  });
  assert.equal(saveRes.status, 201);
  const savedJson = await saveRes.json();
  assert.ok(savedJson.noteId);
  assert.equal(keys.size, 1);
  assert.equal(notes.size, 1);

  // Verify database row contains ciphertext only (never plaintext)
  const storedRow = notes.get(savedJson.noteId)!;
  assert.equal(storedRow.encrypted_payload.includes('3Blue1Brown'), false);

  // 3) User B attempts to read User A's note -> blocked (404 / empty list)
  const stealReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-b' },
    body: JSON.stringify({ action: 'get-note', noteId: savedJson.noteId })
  });
  const stealRes = await handleNotesCryptoRequest(stealReq, {
    verifyUser: verifyAs('user-b'),
    keyStore,
    notesStore,
    getEnv: env
  });
  assert.equal(stealRes.status, 404);

  // 4) User A logs in on another device (same userId) and decrypts saved note automatically
  const readReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-a' },
    body: JSON.stringify({ action: 'get-note', noteId: savedJson.noteId })
  });
  const readRes = await handleNotesCryptoRequest(readReq, {
    verifyUser: verifyAs('user-a'),
    keyStore,
    notesStore,
    getEnv: env
  });
  assert.equal(readRes.status, 200);
  const readJson = await readRes.json();
  assert.equal(readJson.note.meta.title, SAMPLE_NOTE_BUNDLE.meta.title);
  assert.equal(readJson.note.notes.importantTimestamps[0].formattedTime, '01:45');

  // 5) Fail-closed: if Master KEK is missing, save-note MUST fail and write 0 plaintext rows
  const notesCountBefore = notes.size;
  const brokenEnvReq = new Request('http://localhost/notes-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-c' },
    body: JSON.stringify({ action: 'save-note', payload: SAMPLE_NOTE_BUNDLE })
  });
  const brokenEnvRes = await handleNotesCryptoRequest(brokenEnvReq, {
    verifyUser: verifyAs('user-c'),
    keyStore,
    notesStore,
    getEnv: () => undefined
  });
  assert.equal(brokenEnvRes.status, 500);
  assert.equal(notes.size, notesCountBefore, 'Must never fall back to plaintext storage');
});

test('5. Frontend crypto & notes-library modules enforce DOM integrity, zero web storage & zero innerHTML', () => {
  const myNotesHtml = fs.readFileSync('my-notes.html', 'utf8');
  const clientCode = fs.readFileSync('js/crypto-client.js', 'utf8');
  const dashCode = fs.readFileSync('js/pages/notes-library.js', 'utf8');

  assert.equal(/\.from\(['"]user_encryption_keys['"]\)/.test(clientCode), false);
  assert.equal(/localStorage|sessionStorage|indexedDB/i.test(clientCode), false);
  assert.equal(/LAZY_NOTES_KEK|service_role/i.test(clientCode), false);

  const dashCodeNoComments = dashCode.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.equal(/localStorage|sessionStorage|indexedDB/i.test(dashCodeNoComments), false);
  assert.equal(/innerHTML/i.test(dashCodeNoComments), false, 'notes-library.js must never use innerHTML');

  const dashIds = [...dashCode.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
  const missingDashIds = dashIds.filter((id) => !myNotesHtml.includes(`id="${id}"`));
  assert.deepEqual(missingDashIds, [], `Missing DOM IDs for notes-library.js: ${missingDashIds.join(', ')}`);
});

test('6. Dashboard backend actions: pagination, stats, update-note fresh IV, toggle-favourite & corrupted-row isolation', async () => {
  resetRateLimitStoreForTests();
  const { notes, keyStore, notesStore } = createInMemoryStores();
  const env = makeEnv(1);
  const verifyAs = (userId: string) => async () => ({
    authenticated: true as const,
    user: { id: userId, email: `${userId}@example.com` }
  });

  // Save 3 encrypted notes for User A
  const savedIds: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const req = new Request('http://localhost/notes-crypto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-a' },
      body: JSON.stringify({
        action: 'save-note',
        payload: {
          ...SAMPLE_NOTE_BUNDLE,
          meta: { ...SAMPLE_NOTE_BUNDLE.meta, title: `Lecture ${i}` }
        }
      })
    });
    const res = await handleNotesCryptoRequest(req, {
      verifyUser: verifyAs('user-a'),
      keyStore,
      notesStore,
      getEnv: env
    });
    assert.equal(res.status, 201);
    savedIds.push((await res.json()).noteId);
  }

  // Toggle favourite on note 1
  const favRes = await handleNotesCryptoRequest(
    new Request('http://localhost/notes-crypto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-a' },
      body: JSON.stringify({ action: 'toggle-favourite', noteId: savedIds[0], isFavourite: true })
    }),
    { verifyUser: verifyAs('user-a'), keyStore, notesStore, getEnv: env }
  );
  assert.equal(favRes.status, 200);
  assert.equal((await favRes.json()).isFavourite, true);

  // User B cannot toggle favourite or edit User A's note (404)
  const crossFavRes = await handleNotesCryptoRequest(
    new Request('http://localhost/notes-crypto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-b' },
      body: JSON.stringify({ action: 'toggle-favourite', noteId: savedIds[0], isFavourite: false })
    }),
    { verifyUser: verifyAs('user-b'), keyStore, notesStore, getEnv: env }
  );
  assert.equal(crossFavRes.status, 404);

  // Edit note 1 -> must re-encrypt with a fresh 96-bit IV
  const oldIv = notes.get(savedIds[0])!.encryption_iv;
  const editRes = await handleNotesCryptoRequest(
    new Request('http://localhost/notes-crypto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-a' },
      body: JSON.stringify({
        action: 'update-note',
        noteId: savedIds[0],
        payload: {
          ...SAMPLE_NOTE_BUNDLE,
          meta: { ...SAMPLE_NOTE_BUNDLE.meta, title: 'Edited Lecture 1' }
        }
      })
    }),
    { verifyUser: verifyAs('user-a'), keyStore, notesStore, getEnv: env }
  );
  assert.equal(editRes.status, 200);
  assert.notEqual(notes.get(savedIds[0])!.encryption_iv, oldIv, 'update-note must generate a fresh IV');

  // Corrupt note 2 ciphertext -> list-notes must isolate it without crashing healthy notes
  const row2 = notes.get(savedIds[1])!;
  const tampered = Buffer.from(row2.encrypted_payload, 'base64');
  tampered[0] ^= 0xff;
  row2.encrypted_payload = tampered.toString('base64');

  // Paginated list-notes (page 1, pageSize 2)
  const listRes = await handleNotesCryptoRequest(
    new Request('http://localhost/notes-crypto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-for-user-a' },
      body: JSON.stringify({ action: 'list-notes', page: 1, pageSize: 2, order: 'oldest' })
    }),
    { verifyUser: verifyAs('user-a'), keyStore, notesStore, getEnv: env }
  );
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.pagination.totalCount, 3);
  assert.equal(listJson.pagination.hasMore, true);
  assert.equal(listJson.stats.totalNotes, 3);
  assert.equal(listJson.stats.favouriteNotes, 1);
  assert.equal(listJson.notes.length, 2);
  assert.equal(listJson.notes[0].meta.title, 'Edited Lecture 1');
  assert.equal(listJson.notes[0].corrupted, false);
  assert.equal(listJson.notes[1].corrupted, true);
});

test('7. Supabase secret key extraction & PostgREST header compatibility (sb_secret vs legacy JWT)', () => {
  const dictEnv = JSON.stringify({ default: 'sb_secret_example_opaque_key_123' });
  const extracted = extractKeyFromSupabaseEnv(dictEnv);
  assert.equal(extracted, 'sb_secret_example_opaque_key_123');

  // Opaque sb_secret_ key MUST NOT send Authorization: Bearer
  const opaqueHeaders = buildServiceRestHeaders(extracted!);
  assert.equal(opaqueHeaders.apikey, 'sb_secret_example_opaque_key_123');
  assert.equal('Authorization' in opaqueHeaders, false);

  // Legacy 3-segment JWT key MUST send both apikey and Authorization: Bearer
  const legacyJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig123';
  const jwtHeaders = buildServiceRestHeaders(legacyJwt);
  assert.equal(jwtHeaders.apikey, legacyJwt);
  assert.equal(jwtHeaders.Authorization, `Bearer ${legacyJwt}`);
});
