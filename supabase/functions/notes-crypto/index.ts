/**
 * Lazy Notes — Supabase Edge Function: notes-crypto
 *
 * Handles transparent server-managed AES-256-GCM envelope encryption and key management:
 * - `ensure-key`: Concurrency-safe, idempotent per-user DEK provisioning (auto-called on login).
 * - `save-note`: Encrypts full study note payload (title, URL, summary, topics, concepts,
 *   takeaways, timestamps) with fresh 96-bit IV + AAD(userId, noteId) before persisting to `public.notes`.
 * - `list-notes` / `get-note`: Fetches encrypted rows via caller-JWT RLS and decrypts for owner.
 * - `delete-note`: Deletes an owned note via caller-JWT RLS.
 *
 * Security Invariants:
 * - Every request MUST pass server-side JWT verification (`_shared/auth.ts`).
 * - User identity is derived strictly from the verified JWT (never from request body).
 * - Plaintext DEKs and Master KEKs NEVER leave Edge isolate RAM and NEVER appear in logs/responses.
 * - Direct frontend access to `public.user_encryption_keys` is revoked at DB level; key rows are
 *   accessed exclusively inside this function strictly scoped to `verifiedUserId`.
 * - All `public.notes` queries execute with the caller's verified JWT + anon key so PostgreSQL RLS
 *   enforces `auth.uid() = user_id` on every read/write/delete.
 * - Fail-closed: if encryption fails, nothing is ever written in plaintext.
 */

import { extractBearerToken, verifyAuthenticatedUser } from '../_shared/auth.ts';
import { errorResponse, handlePreflight, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import {
  CryptoServiceError,
  decryptNotePayload,
  ENCRYPTION_FORMAT_VERSION,
  encryptNotePayload,
  generateRandomDekBytes,
  getActiveKekVersion,
  unwrapUserDek,
  wrapUserDek,
  WRAPPING_SCHEME
} from '../_shared/crypto.ts';
import {
  createPersistentRateLimitStore,
  enforcePerMinuteLimit,
  getGenerationLimits,
  parseJsonBodyWithLimit,
  readPositiveIntEnv,
  type PersistentRateLimitStore
} from '../_shared/rate-limit.ts';

export interface StoredKeyRow {
  user_id: string;
  wrapped_key: string;
  wrapping_iv: string;
  key_version: number;
  kek_version: number;
  wrapping_scheme?: string;
}

export interface StoredNoteRow {
  id: string;
  user_id: string;
  encrypted_payload: string;
  encryption_iv: string;
  encryption_version: number;
  key_version: number;
  is_favourite: boolean;
  created_at: string;
  updated_at: string;
}

export interface KeyStoreAdapter {
  getByUserId(userId: string): Promise<StoredKeyRow | null>;
  insertIfAbsent(row: StoredKeyRow): Promise<void>;
  updateWrappedKey(
    userId: string,
    keyVersion: number,
    update: { wrapped_key: string; wrapping_iv: string; kek_version: number }
  ): Promise<void>;
}

export interface NotesListOptions {
  offset: number;
  limit: number;
  favouritesOnly?: boolean;
  order?: 'newest' | 'oldest';
}

export interface NotesStats {
  totalNotes: number;
  favouriteNotes: number;
  notesThisWeek: number;
}

export interface NotesStoreAdapter {
  insert(
    row: {
      id: string;
      user_id: string;
      encrypted_payload: string;
      encryption_iv: string;
      encryption_version: number;
      key_version: number;
      is_favourite: boolean;
    },
    userJwt: string
  ): Promise<StoredNoteRow>;
  list(
    userJwt: string,
    options: NotesListOptions
  ): Promise<{ rows: StoredNoteRow[]; totalCount: number }>;
  getStats(userJwt: string): Promise<NotesStats>;
  getById(noteId: string, userJwt: string): Promise<StoredNoteRow | null>;
  updateEncrypted(
    noteId: string,
    update: {
      encrypted_payload: string;
      encryption_iv: string;
      encryption_version: number;
      key_version: number;
      updated_at: string;
    },
    userJwt: string
  ): Promise<StoredNoteRow | null>;
  updateFavourite(
    noteId: string,
    isFavourite: boolean,
    userJwt: string
  ): Promise<StoredNoteRow | null>;
  deleteById(noteId: string, userJwt: string): Promise<boolean>;
}

export interface NotesCryptoDeps {
  verifyUser?: typeof verifyAuthenticatedUser;
  keyStore?: KeyStoreAdapter;
  notesStore?: NotesStoreAdapter;
  rateLimitStore?: PersistentRateLimitStore | null;
  getEnv?: (name: string) => string | undefined;
}

interface NotesCryptoRequestBody {
  action?: unknown;
  noteId?: unknown;
  payload?: unknown;
  isFavourite?: unknown;
  favouritesOnly?: unknown;
  order?: unknown;
  page?: unknown;
  pageSize?: unknown;
  limit?: unknown;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function defaultGetEnv(name: string): string | undefined {
  if (typeof Deno === 'undefined') return undefined;
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : undefined;
}

/**
 * Extracts the first key from Supabase's JSON dictionary env vars
 * (`SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS`) or plain string fallbacks.
 */
export function extractKeyFromSupabaseEnv(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const first = parsed.find((v) => typeof v === 'string' && v.trim());
        return typeof first === 'string' ? first.trim() : undefined;
      }
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (typeof obj.default === 'string' && obj.default.trim()) {
          return obj.default.trim();
        }
        const firstVal = Object.values(obj).find((v) => typeof v === 'string' && v.trim());
        return typeof firstVal === 'string' ? firstVal.trim() : undefined;
      }
    } catch {
      return undefined;
    }
  }
  return trimmed.split(',')[0]?.trim() || undefined;
}

/**
 * Builds PostgREST auth headers compatible with BOTH modern opaque `sb_secret_...`
 * keys (apikey header ONLY — never Bearer!) and legacy 3-segment JWT service_role keys.
 */
export function buildServiceRestHeaders(
  secretKey: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const isLegacyJwt = /^eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(secretKey);
  const base: Record<string, string> = {
    apikey: secretKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra
  };
  if (isLegacyJwt) {
    base.Authorization = `Bearer ${secretKey}`;
  }
  return base;
}

/**
 * PostgREST adapter for `public.user_encryption_keys`.
 * Only invoked AFTER server-side JWT verification and strictly scoped to `verifiedUserId`.
 */
function createRestKeyStore(getEnv: (name: string) => string | undefined): KeyStoreAdapter {
  const supabaseUrl = (getEnv('SUPABASE_URL') || '').replace(/\/+$/, '');
  const modernSecret = extractKeyFromSupabaseEnv(getEnv('SUPABASE_SECRET_KEYS'));
  const legacyServiceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const candidateKeys = [modernSecret, legacyServiceKey].filter(
    (k, idx, arr): k is string => Boolean(k) && arr.indexOf(k) === idx
  );

  function requireConfig() {
    if (!supabaseUrl || candidateKeys.length === 0) {
      throw new CryptoServiceError(
        'KEY_MANAGEMENT_ERROR',
        'Key storage backend is not configured on the server.',
        500
      );
    }
  }

  async function requestWithKeyFallback(
    operation: string,
    url: string,
    method: 'GET' | 'POST' | 'PATCH',
    options?: { extraHeaders?: Record<string, string>; body?: string }
  ): Promise<Response> {
    requireConfig();
    let lastRes: Response | null = null;

    for (const key of candidateKeys) {
      const res = await fetch(url, {
        method,
        headers: buildServiceRestHeaders(key, options?.extraHeaders),
        ...(options?.body !== undefined ? { body: options.body } : {})
      });
      if (res.ok) return res;
      lastRes = res;

      // Retry next candidate key only on auth rejection (e.g., legacy JWT disabled)
      if (res.status !== 401 && res.status !== 403) {
        break;
      }
    }

    let pgCode = 'unknown';
    if (lastRes) {
      try {
        const errBody = (await lastRes.json()) as { code?: string };
        if (errBody && typeof errBody.code === 'string') pgCode = errBody.code;
      } catch {
        // ignore non-JSON body
      }
    }

    console.error(
      JSON.stringify({
        service: 'lazy-notes-crypto',
        event: 'key_store_request_failed',
        operation,
        httpStatus: lastRes ? lastRes.status : 0,
        pgCode,
        timestamp: new Date().toISOString()
      })
    );

    return lastRes!;
  }

  return {
    async getByUserId(userId: string): Promise<StoredKeyRow | null> {
      const url = `${supabaseUrl}/rest/v1/user_encryption_keys?user_id=eq.${encodeURIComponent(
        userId
      )}&select=user_id,wrapped_key,wrapping_iv,key_version,kek_version,wrapping_scheme&limit=1`;
      const res = await requestWithKeyFallback('getByUserId', url, 'GET');
      if (!res.ok) {
        throw new CryptoServiceError(
          'KEY_MANAGEMENT_ERROR',
          'Failed to retrieve user encryption key.',
          500
        );
      }
      const rows = (await res.json()) as StoredKeyRow[];
      return rows[0] || null;
    },

    async insertIfAbsent(row: StoredKeyRow): Promise<void> {
      const url = `${supabaseUrl}/rest/v1/user_encryption_keys?on_conflict=user_id`;
      const res = await requestWithKeyFallback('insertIfAbsent', url, 'POST', {
        extraHeaders: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({
          user_id: row.user_id,
          wrapped_key: row.wrapped_key,
          wrapping_iv: row.wrapping_iv,
          key_version: row.key_version,
          kek_version: row.kek_version,
          wrapping_scheme: row.wrapping_scheme || WRAPPING_SCHEME,
          key_salt: null,
          kdf_parameters: {}
        })
      });
      if (!res.ok) {
        throw new CryptoServiceError(
          'KEY_MANAGEMENT_ERROR',
          'Failed to provision user encryption key.',
          500
        );
      }
    },

    async updateWrappedKey(
      userId: string,
      keyVersion: number,
      update: { wrapped_key: string; wrapping_iv: string; kek_version: number }
    ): Promise<void> {
      const url = `${supabaseUrl}/rest/v1/user_encryption_keys?user_id=eq.${encodeURIComponent(
        userId
      )}&key_version=eq.${keyVersion}`;
      const res = await requestWithKeyFallback('updateWrappedKey', url, 'PATCH', {
        extraHeaders: { Prefer: 'return=minimal' },
        body: JSON.stringify(update)
      });
      if (!res.ok) {
        throw new CryptoServiceError(
          'KEY_MANAGEMENT_ERROR',
          'Failed to re-wrap encryption key.',
          500
        );
      }
    }
  };
}

/**
 * User-scoped PostgREST adapter for `public.notes`.
 * Uses the caller's verified JWT + public publishable/anon key so PostgreSQL RLS
 * (`auth.uid() = user_id`) is strictly enforced on every query (never bypasses RLS).
 */
function createUserScopedNotesStore(
  getEnv: (name: string) => string | undefined,
  callerApiKey?: string | null
): NotesStoreAdapter {
  const supabaseUrl = (getEnv('SUPABASE_URL') || '').replace(/\/+$/, '');
  const publicKey =
    (callerApiKey && callerApiKey.trim()) ||
    extractKeyFromSupabaseEnv(getEnv('SUPABASE_PUBLISHABLE_KEYS')) ||
    getEnv('SUPABASE_ANON_KEY') ||
    '';

  function requireConfig() {
    if (!supabaseUrl || !publicKey) {
      throw new CryptoServiceError('ENCRYPTION_ERROR', 'Notes database is not configured.', 500);
    }
  }

  function userHeaders(userJwt: string, extra: Record<string, string> = {}): Record<string, string> {
    return {
      apikey: publicKey,
      Authorization: `Bearer ${userJwt}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...extra
    };
  }

  return {
    async insert(row, userJwt): Promise<StoredNoteRow> {
      requireConfig();
      const url = `${supabaseUrl}/rest/v1/notes`;
      const res = await fetch(url, {
        method: 'POST',
        headers: userHeaders(userJwt, { Prefer: 'return=representation' }),
        body: JSON.stringify(row)
      });
      if (!res.ok) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Failed to persist encrypted note.', 500);
      }
      const inserted = (await res.json()) as StoredNoteRow[];
      if (!inserted[0]) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Encrypted note persistence returned no row.', 500);
      }
      return inserted[0];
    },

    async list(userJwt, options): Promise<{ rows: StoredNoteRow[]; totalCount: number }> {
      requireConfig();
      const safeLimit = Math.min(Math.max(1, options.limit), 50);
      const safeOffset = Math.max(0, options.offset);
      const orderDir = options.order === 'oldest' ? 'asc' : 'desc';
      const favFilter = options.favouritesOnly ? '&is_favourite=eq.true' : '';
      const url = `${supabaseUrl}/rest/v1/notes?select=id,user_id,encrypted_payload,encryption_iv,encryption_version,key_version,is_favourite,created_at,updated_at${favFilter}&order=created_at.${orderDir}&limit=${safeLimit}&offset=${safeOffset}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: userHeaders(userJwt, { Prefer: 'count=exact' })
      });
      if (!res.ok) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Failed to fetch saved notes.', 500);
      }
      const rows = (await res.json()) as StoredNoteRow[];
      const contentRange = res.headers.get('content-range') || '';
      const totalMatch = contentRange.match(/\/(\d+)$/);
      const totalCount = totalMatch ? Number.parseInt(totalMatch[1], 10) : safeOffset + rows.length;
      return { rows, totalCount };
    },

    async getStats(userJwt): Promise<NotesStats> {
      requireConfig();
      const url = `${supabaseUrl}/rest/v1/notes?select=is_favourite,created_at&limit=2000`;
      const res = await fetch(url, { method: 'GET', headers: userHeaders(userJwt) });
      if (!res.ok) {
        return { totalNotes: 0, favouriteNotes: 0, notesThisWeek: 0 };
      }
      const rows = (await res.json()) as Array<{ is_favourite?: boolean; created_at?: string }>;
      const weekCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      let favouriteNotes = 0;
      let notesThisWeek = 0;
      for (const r of rows) {
        if (r.is_favourite) favouriteNotes++;
        const createdMs = r.created_at ? Date.parse(r.created_at) : NaN;
        if (Number.isFinite(createdMs) && createdMs >= weekCutoff) notesThisWeek++;
      }
      return {
        totalNotes: rows.length,
        favouriteNotes,
        notesThisWeek
      };
    },

    async getById(noteId, userJwt): Promise<StoredNoteRow | null> {
      requireConfig();
      const url = `${supabaseUrl}/rest/v1/notes?id=eq.${encodeURIComponent(
        noteId
      )}&select=id,user_id,encrypted_payload,encryption_iv,encryption_version,key_version,is_favourite,created_at,updated_at&limit=1`;
      const res = await fetch(url, { method: 'GET', headers: userHeaders(userJwt) });
      if (!res.ok) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Failed to fetch saved note.', 500);
      }
      const rows = (await res.json()) as StoredNoteRow[];
      return rows[0] || null;
    },

    async updateEncrypted(noteId, update, userJwt): Promise<StoredNoteRow | null> {
      requireConfig();
      const url = `${supabaseUrl}/rest/v1/notes?id=eq.${encodeURIComponent(noteId)}`;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: userHeaders(userJwt, { Prefer: 'return=representation' }),
        body: JSON.stringify(update)
      });
      if (!res.ok) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Failed to update encrypted note.', 500);
      }
      const updated = (await res.json()) as StoredNoteRow[];
      return updated[0] || null;
    },

    async updateFavourite(noteId, isFavourite, userJwt): Promise<StoredNoteRow | null> {
      requireConfig();
      const url = `${supabaseUrl}/rest/v1/notes?id=eq.${encodeURIComponent(noteId)}`;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: userHeaders(userJwt, { Prefer: 'return=representation' }),
        body: JSON.stringify({
          is_favourite: isFavourite,
          updated_at: new Date().toISOString()
        })
      });
      if (!res.ok) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Failed to update favourite status.', 500);
      }
      const updated = (await res.json()) as StoredNoteRow[];
      return updated[0] || null;
    },

    async deleteById(noteId, userJwt): Promise<boolean> {
      requireConfig();
      const url = `${supabaseUrl}/rest/v1/notes?id=eq.${encodeURIComponent(noteId)}`;
      const res = await fetch(url, {
        method: 'DELETE',
        headers: userHeaders(userJwt, { Prefer: 'return=representation' })
      });
      if (!res.ok) {
        throw new CryptoServiceError('ENCRYPTION_ERROR', 'Failed to delete saved note.', 500);
      }
      const deleted = (await res.json()) as StoredNoteRow[];
      return deleted.length > 0;
    }
  };
}

/**
 * Concurrency-safe, idempotent key provisioning and lazy KEK rotation.
 * Never overwrites an existing DEK; concurrent first-time logins converge on the single winner row.
 */
export async function ensureAndLoadUserDek(
  userId: string,
  keyStore: KeyStoreAdapter,
  getEnv: (name: string) => string | undefined = defaultGetEnv
): Promise<{
  dek: CryptoKey;
  keyRow: StoredKeyRow;
  newlyProvisioned: boolean;
}> {
  const activeKekVersion = getActiveKekVersion(getEnv);
  let row = await keyStore.getByUserId(userId);
  let newlyProvisioned = false;

  if (!row) {
    const rawDek = generateRandomDekBytes();
    const wrapped = await wrapUserDek(rawDek, userId, 1, activeKekVersion, getEnv);
    // Wipe temporary raw DEK buffer after wrapping
    rawDek.fill(0);

    await keyStore.insertIfAbsent({
      user_id: userId,
      wrapped_key: wrapped.wrappedKey,
      wrapping_iv: wrapped.wrappingIv,
      key_version: wrapped.keyVersion,
      kek_version: wrapped.kekVersion,
      wrapping_scheme: wrapped.wrappingScheme
    });

    // Always re-read canonical row so concurrent logins use the winning key
    row = await keyStore.getByUserId(userId);
    if (!row) {
      throw new CryptoServiceError(
        'KEY_MANAGEMENT_ERROR',
        'Could not load encryption key after provisioning.',
        500
      );
    }
    newlyProvisioned = row.wrapped_key === wrapped.wrappedKey;
  }

  const { cryptoKey, rawBytes } = await unwrapUserDek(
    {
      wrappedKey: row.wrapped_key,
      wrappingIv: row.wrapping_iv,
      keyVersion: row.key_version,
      kekVersion: row.kek_version || 1
    },
    userId,
    getEnv
  );

  // Lazy zero-downtime KEK rotation when active KEK version is newer than stored kek_version
  if ((row.kek_version || 1) < activeKekVersion) {
    try {
      const rewrapped = await wrapUserDek(
        rawBytes,
        userId,
        row.key_version,
        activeKekVersion,
        getEnv
      );
      await keyStore.updateWrappedKey(userId, row.key_version, {
        wrapped_key: rewrapped.wrappedKey,
        wrapping_iv: rewrapped.wrappingIv,
        kek_version: rewrapped.kekVersion
      });
      row = {
        ...row,
        wrapped_key: rewrapped.wrappedKey,
        wrapping_iv: rewrapped.wrappingIv,
        kek_version: rewrapped.kekVersion
      };
    } catch {
      // Non-fatal: current unwrap succeeded; retry re-wrap on next session
    }
  }

  rawBytes.fill(0);
  return { dek: cryptoKey, keyRow: row, newlyProvisioned };
}

function validateNotePayloadForSave(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const obj = payload as Record<string, unknown>;
  if (!obj.meta || typeof obj.meta !== 'object' || !obj.notes || typeof obj.notes !== 'object') {
    return null;
  }
  return obj;
}

export async function handleNotesCryptoRequest(
  req: Request,
  deps: NotesCryptoDeps = {}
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
  const userJwt = extractBearerToken(req) || '';

  const notesLimit = readPositiveIntEnv('RL_NOTES_PER_MIN', 60, deps.getEnv);
  const rate = await enforcePerMinuteLimit(req, {
    subjectKey: `user:${verifiedUserId}`,
    endpoint: 'notes-crypto',
    limit: notesLimit,
    store: deps.rateLimitStore,
    getEnv: deps.getEnv
  });
  if (!rate.allowed) {
    return errorResponse(
      req,
      429,
      'RATE_LIMITED',
      `Too many requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
      true,
      { 'Retry-After': String(rate.retryAfterSeconds) },
      { retryAfterSeconds: rate.retryAfterSeconds }
    );
  }

  const parsedBody = await parseJsonBodyWithLimit<NotesCryptoRequestBody>(req, 512 * 1024);
  if (!parsedBody.ok) {
    return errorResponse(req, parsedBody.status, parsedBody.code, parsedBody.error, false);
  }

  const action = typeof parsedBody.data.action === 'string' ? parsedBody.data.action.trim() : '';
  const getEnv = deps.getEnv ?? defaultGetEnv;
  const keyStore = deps.keyStore ?? createRestKeyStore(getEnv);
  const notesStore = deps.notesStore ?? createUserScopedNotesStore(getEnv, req.headers.get('apikey'));

  try {
    if (action === 'get-quota') {
      const limits = getGenerationLimits(getEnv);
      const rlStore =
        deps.rateLimitStore !== undefined
          ? deps.rateLimitStore
          : createPersistentRateLimitStore(getEnv);

      if (!rlStore) {
        return jsonResponse(req, {
          success: true,
          quota: {
            hourlyLimit: limits.hourlyLimit,
            hourlyRemaining: limits.hourlyLimit,
            dailyLimit: limits.dailyLimit,
            dailyRemaining: limits.dailyLimit
          }
        });
      }

      try {
        const status = await rlStore.getQuotaStatus(
          `user:${verifiedUserId}`,
          limits.hourlyLimit,
          limits.dailyLimit
        );
        return jsonResponse(req, {
          success: true,
          quota: {
            hourlyLimit: limits.hourlyLimit,
            hourlyRemaining: status.hourly_remaining,
            hourlyResetAt: status.hourly_reset_at,
            dailyLimit: limits.dailyLimit,
            dailyRemaining: status.daily_remaining,
            dailyResetAt: status.daily_reset_at
          }
        });
      } catch {
        return jsonResponse(req, {
          success: true,
          quota: {
            hourlyLimit: limits.hourlyLimit,
            hourlyRemaining: limits.hourlyLimit,
            dailyLimit: limits.dailyLimit,
            dailyRemaining: limits.dailyLimit
          }
        });
      }
    }

    if (action === 'ensure-key') {
      const { keyRow, newlyProvisioned } = await ensureAndLoadUserDek(
        verifiedUserId,
        keyStore,
        getEnv
      );
      return jsonResponse(req, {
        success: true,
        ready: true,
        newlyProvisioned,
        keyVersion: keyRow.key_version,
        kekVersion: keyRow.kek_version || 1,
        wrappingScheme: keyRow.wrapping_scheme || WRAPPING_SCHEME
      });
    }

    if (action === 'save-note') {
      const validPayload = validateNotePayloadForSave(parsedBody.data.payload);
      if (!validPayload) {
        return errorResponse(
          req,
          400,
          'INVALID_JSON',
          'Invalid study note payload. Expected { meta, notes }.',
          false
        );
      }

      const { dek, keyRow } = await ensureAndLoadUserDek(verifiedUserId, keyStore, getEnv);
      const noteId = crypto.randomUUID();
      const envelope = await encryptNotePayload(validPayload, dek, {
        userId: verifiedUserId,
        noteId,
        keyVersion: keyRow.key_version,
        encryptionVersion: ENCRYPTION_FORMAT_VERSION
      });

      const savedRow = await notesStore.insert(
        {
          id: noteId,
          user_id: verifiedUserId,
          encrypted_payload: envelope.encryptedPayload,
          encryption_iv: envelope.encryptionIv,
          encryption_version: envelope.encryptionVersion,
          key_version: envelope.keyVersion,
          is_favourite: Boolean(parsedBody.data.isFavourite)
        },
        userJwt
      );

      return jsonResponse(
        req,
        {
          success: true,
          noteId: savedRow.id,
          encryptionVersion: savedRow.encryption_version,
          keyVersion: savedRow.key_version,
          createdAt: savedRow.created_at
        },
        201
      );
    }

    if (action === 'list-notes') {
      const rawPage =
        typeof parsedBody.data.page === 'number' && Number.isFinite(parsedBody.data.page)
          ? Math.floor(parsedBody.data.page)
          : 1;
      const page = Math.max(1, rawPage);
      const rawPageSize =
        typeof parsedBody.data.pageSize === 'number' && Number.isFinite(parsedBody.data.pageSize)
          ? Math.floor(parsedBody.data.pageSize)
          : typeof parsedBody.data.limit === 'number' && Number.isFinite(parsedBody.data.limit)
            ? Math.floor(parsedBody.data.limit)
            : 12;
      const pageSize = Math.min(Math.max(1, rawPageSize), 50);
      const offset = (page - 1) * pageSize;
      const favouritesOnly = Boolean(parsedBody.data.favouritesOnly);
      const order = parsedBody.data.order === 'oldest' ? 'oldest' : 'newest';

      const [{ dek }, listResult, stats] = await Promise.all([
        ensureAndLoadUserDek(verifiedUserId, keyStore, getEnv),
        notesStore.list(userJwt, { offset, limit: pageSize, favouritesOnly, order }),
        notesStore.getStats(userJwt)
      ]);

      const decryptedNotes = [];
      for (const row of listResult.rows) {
        // Enforce server-side owner match in addition to RLS and AAD binding
        if (row.user_id !== verifiedUserId) continue;
        try {
          const decrypted = await decryptNotePayload<Record<string, unknown>>(
            {
              encryptedPayload: row.encrypted_payload,
              encryptionIv: row.encryption_iv,
              encryptionVersion: row.encryption_version,
              keyVersion: row.key_version
            },
            dek,
            { userId: verifiedUserId, noteId: row.id }
          );
          decryptedNotes.push({
            id: row.id,
            isFavourite: row.is_favourite,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            corrupted: false,
            ...decrypted
          });
        } catch {
          // Isolate a single corrupted row so healthy notes remain accessible
          decryptedNotes.push({
            id: row.id,
            isFavourite: row.is_favourite,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            corrupted: true
          });
        }
      }

      return jsonResponse(req, {
        success: true,
        notes: decryptedNotes,
        pagination: {
          page,
          pageSize,
          totalCount: listResult.totalCount,
          hasMore: offset + listResult.rows.length < listResult.totalCount
        },
        stats
      });
    }

    if (action === 'update-note') {
      const noteId = typeof parsedBody.data.noteId === 'string' ? parsedBody.data.noteId.trim() : '';
      if (!UUID_REGEX.test(noteId)) {
        return errorResponse(req, 400, 'INVALID_JSON', 'A valid noteId UUID is required.', false);
      }

      const validPayload = validateNotePayloadForSave(parsedBody.data.payload);
      if (!validPayload) {
        return errorResponse(
          req,
          400,
          'INVALID_JSON',
          'Invalid study note payload. Expected { meta, notes }.',
          false
        );
      }

      // Verify ownership via RLS before re-encrypting
      const existing = await notesStore.getById(noteId, userJwt);
      if (!existing || existing.user_id !== verifiedUserId) {
        return errorResponse(req, 404, 'NOT_FOUND', 'Saved note not found.', false);
      }

      const { dek, keyRow } = await ensureAndLoadUserDek(verifiedUserId, keyStore, getEnv);
      const envelope = await encryptNotePayload(validPayload, dek, {
        userId: verifiedUserId,
        noteId,
        keyVersion: keyRow.key_version,
        encryptionVersion: ENCRYPTION_FORMAT_VERSION
      });

      const updatedRow = await notesStore.updateEncrypted(
        noteId,
        {
          encrypted_payload: envelope.encryptedPayload,
          encryption_iv: envelope.encryptionIv,
          encryption_version: envelope.encryptionVersion,
          key_version: envelope.keyVersion,
          updated_at: new Date().toISOString()
        },
        userJwt
      );

      if (!updatedRow) {
        return errorResponse(req, 404, 'NOT_FOUND', 'Saved note not found.', false);
      }

      return jsonResponse(req, {
        success: true,
        noteId: updatedRow.id,
        updatedAt: updatedRow.updated_at,
        encryptionVersion: updatedRow.encryption_version,
        keyVersion: updatedRow.key_version
      });
    }

    if (action === 'toggle-favourite') {
      const noteId = typeof parsedBody.data.noteId === 'string' ? parsedBody.data.noteId.trim() : '';
      if (!UUID_REGEX.test(noteId)) {
        return errorResponse(req, 400, 'INVALID_JSON', 'A valid noteId UUID is required.', false);
      }
      if (typeof parsedBody.data.isFavourite !== 'boolean') {
        return errorResponse(req, 400, 'INVALID_JSON', 'isFavourite must be a boolean.', false);
      }

      const updatedRow = await notesStore.updateFavourite(
        noteId,
        parsedBody.data.isFavourite,
        userJwt
      );
      if (!updatedRow || updatedRow.user_id !== verifiedUserId) {
        return errorResponse(req, 404, 'NOT_FOUND', 'Saved note not found.', false);
      }

      return jsonResponse(req, {
        success: true,
        noteId: updatedRow.id,
        isFavourite: updatedRow.is_favourite,
        updatedAt: updatedRow.updated_at
      });
    }

    if (action === 'get-note') {
      const noteId = typeof parsedBody.data.noteId === 'string' ? parsedBody.data.noteId.trim() : '';
      if (!UUID_REGEX.test(noteId)) {
        return errorResponse(req, 400, 'INVALID_JSON', 'A valid noteId UUID is required.', false);
      }

      const { dek } = await ensureAndLoadUserDek(verifiedUserId, keyStore, getEnv);
      const row = await notesStore.getById(noteId, userJwt);
      if (!row || row.user_id !== verifiedUserId) {
        return errorResponse(req, 404, 'NOT_FOUND', 'Saved note not found.', false);
      }

      const decrypted = await decryptNotePayload<Record<string, unknown>>(
        {
          encryptedPayload: row.encrypted_payload,
          encryptionIv: row.encryption_iv,
          encryptionVersion: row.encryption_version,
          keyVersion: row.key_version
        },
        dek,
        { userId: verifiedUserId, noteId: row.id }
      );

      return jsonResponse(req, {
        success: true,
        note: {
          id: row.id,
          isFavourite: row.is_favourite,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          ...decrypted
        }
      });
    }

    if (action === 'delete-note') {
      const noteId = typeof parsedBody.data.noteId === 'string' ? parsedBody.data.noteId.trim() : '';
      if (!UUID_REGEX.test(noteId)) {
        return errorResponse(req, 400, 'INVALID_JSON', 'A valid noteId UUID is required.', false);
      }
      const deleted = await notesStore.deleteById(noteId, userJwt);
      if (!deleted) {
        return errorResponse(req, 404, 'NOT_FOUND', 'Saved note not found.', false);
      }
      return jsonResponse(req, { success: true, deleted: true, noteId });
    }

    return errorResponse(
      req,
      400,
      'INVALID_JSON',
      'Unsupported action. Use ensure-key, save-note, list-notes, get-note, update-note, toggle-favourite, or delete-note.',
      false
    );
  } catch (err) {
    if (err instanceof CryptoServiceError) {
      return errorResponse(req, err.status, err.code, err.message, false);
    }
    console.error(
      JSON.stringify({
        service: 'lazy-notes-crypto',
        event: 'unexpected_error',
        action,
        timestamp: new Date().toISOString()
      })
    );
    return errorResponse(
      req,
      500,
      'INTERNAL_ERROR',
      'An error occurred while securing your study notes. Please try again.',
      true
    );
  }
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleNotesCryptoRequest(req));
}
