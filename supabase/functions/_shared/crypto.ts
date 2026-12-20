/**
 * Lazy Notes — Server-Managed AES-256-GCM Envelope Encryption Module
 *
 * Uses standard Web Crypto API (`crypto.subtle` & `crypto.getRandomValues`).
 * Zero custom cryptographic primitives.
 *
 * Security Classification:
 * Server-managed application-layer envelope encryption at rest (KEK/DEK).
 * Protects PostgreSQL rows, backups, and cross-user isolation with per-user DEKs
 * and authenticated additional data (AAD). NOT advertised as zero-knowledge E2EE.
 */

export const ENCRYPTION_FORMAT_VERSION = 1;
export const WRAPPING_SCHEME = 'server-envelope-aes256gcm';
export const KEY_LENGTH_BYTES = 32; // 256-bit AES key
export const IV_LENGTH_BYTES = 12; // 96-bit GCM IV

export class CryptoServiceError extends Error {
  readonly code: 'ENCRYPTION_ERROR' | 'KEY_MANAGEMENT_ERROR';
  readonly status: number;

  constructor(
    code: 'ENCRYPTION_ERROR' | 'KEY_MANAGEMENT_ERROR',
    message: string,
    status = 500
  ) {
    super(message);
    this.name = 'CryptoServiceError';
    this.code = code;
    this.status = status;
  }
}

export interface WrappedDekRecord {
  wrappedKey: string; // Base64 AES-256-GCM ciphertext + 128-bit auth tag
  wrappingIv: string; // Base64 96-bit IV
  keyVersion: number;
  kekVersion: number;
  wrappingScheme: string;
}

export interface EncryptedNoteEnvelope {
  encryptedPayload: string; // Base64 AES-256-GCM ciphertext + 128-bit auth tag
  encryptionIv: string; // Base64 96-bit IV
  encryptionVersion: number;
  keyVersion: number;
}

type EnvGetter = (name: string) => string | undefined;

function defaultEnvGetter(name: string): string | undefined {
  if (typeof Deno !== 'undefined') {
    return Deno.env.get(name);
  }
  return undefined;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof b64 !== 'string' || !b64.trim()) {
    throw new CryptoServiceError('ENCRYPTION_ERROR', 'Invalid empty Base64 value.', 400);
  }
  try {
    const binary = atob(b64.trim());
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    throw new CryptoServiceError('ENCRYPTION_ERROR', 'Malformed Base64 cryptographic material.', 400);
  }
}

/**
 * Generates a fresh 96-bit (12-byte) cryptographically random IV for AES-GCM.
 */
export function generateIv(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
}

/**
 * Generates a unique, cryptographically random 256-bit (32-byte) Data Encryption Key (DEK).
 * Never derived from user IDs, emails, passwords, JWTs, or OAuth tokens.
 */
export function generateRandomDekBytes(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
}

export function getActiveKekVersion(getEnv: EnvGetter = defaultEnvGetter): number {
  const raw = getEnv('LAZY_NOTES_ACTIVE_KEK_VERSION');
  const parsed = raw ? Number.parseInt(raw.trim(), 10) : 1;
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

/**
 * Loads a versioned 256-bit Master Key Encryption Key (KEK) from Supabase Edge Secrets
 * (`LAZY_NOTES_KEK_V1`, `LAZY_NOTES_KEK_V2`, ...) as a non-extractable Web Crypto key.
 */
export async function loadMasterKek(
  kekVersion: number,
  getEnv: EnvGetter = defaultEnvGetter
): Promise<CryptoKey> {
  if (!Number.isInteger(kekVersion) || kekVersion < 1) {
    throw new CryptoServiceError('KEY_MANAGEMENT_ERROR', 'Invalid KEK version requested.', 500);
  }

  const secretName = `LAZY_NOTES_KEK_V${kekVersion}`;
  const rawSecret = getEnv(secretName);
  if (!rawSecret || !rawSecret.trim()) {
    throw new CryptoServiceError(
      'KEY_MANAGEMENT_ERROR',
      'Server encryption master key is not configured.',
      500
    );
  }

  const keyBytes = base64ToBytes(rawSecret);
  if (keyBytes.byteLength !== KEY_LENGTH_BYTES) {
    throw new CryptoServiceError(
      'KEY_MANAGEMENT_ERROR',
      'Server encryption master key has an invalid key length (expected 256-bit).',
      500
    );
  }

  return crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function buildDekWrapAad(userId: string, keyVersion: number): Uint8Array {
  return new TextEncoder().encode(`lazy-notes:dek:v1:${userId}:${keyVersion}`);
}

function buildNoteAad(
  userId: string,
  noteId: string,
  encryptionVersion: number,
  keyVersion: number
): Uint8Array {
  return new TextEncoder().encode(
    `lazy-notes:note:v${encryptionVersion}:${userId}:${noteId}:${keyVersion}`
  );
}

/**
 * Wraps a raw 256-bit user DEK using the specified Master KEK with AES-256-GCM + fresh 96-bit IV + AAD.
 */
export async function wrapUserDek(
  rawDekBytes: Uint8Array,
  userId: string,
  keyVersion: number,
  kekVersion: number,
  getEnv: EnvGetter = defaultEnvGetter
): Promise<WrappedDekRecord> {
  if (rawDekBytes.byteLength !== KEY_LENGTH_BYTES) {
    throw new CryptoServiceError('KEY_MANAGEMENT_ERROR', 'Invalid DEK length.', 500);
  }

  const kek = await loadMasterKek(kekVersion, getEnv);
  const iv = generateIv();
  const aad = buildDekWrapAad(userId, keyVersion);

  const wrappedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    kek,
    rawDekBytes
  );

  return {
    wrappedKey: bytesToBase64(new Uint8Array(wrappedBuf)),
    wrappingIv: bytesToBase64(iv),
    keyVersion,
    kekVersion,
    wrappingScheme: WRAPPING_SCHEME
  };
}

/**
 * Unwraps a user's DEK into ephemeral isolate memory as a non-extractable AES-256-GCM CryptoKey.
 * Fails closed if the wrapped key, IV, or AAD (userId / keyVersion) was tampered with.
 */
export async function unwrapUserDek(
  record: {
    wrappedKey: string;
    wrappingIv: string;
    keyVersion: number;
    kekVersion: number;
  },
  userId: string,
  getEnv: EnvGetter = defaultEnvGetter
): Promise<{ cryptoKey: CryptoKey; rawBytes: Uint8Array }> {
  const kek = await loadMasterKek(record.kekVersion, getEnv);
  const iv = base64ToBytes(record.wrappingIv);
  if (iv.byteLength !== IV_LENGTH_BYTES) {
    throw new CryptoServiceError('KEY_MANAGEMENT_ERROR', 'Corrupted key wrapping IV.', 500);
  }

  const ciphertext = base64ToBytes(record.wrappedKey);
  const aad = buildDekWrapAad(userId, record.keyVersion);

  let rawDekBuf: ArrayBuffer;
  try {
    rawDekBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      kek,
      ciphertext
    );
  } catch {
    throw new CryptoServiceError(
      'KEY_MANAGEMENT_ERROR',
      'Unable to authenticate or unwrap user encryption key.',
      500
    );
  }

  const rawBytes = new Uint8Array(rawDekBuf);
  if (rawBytes.byteLength !== KEY_LENGTH_BYTES) {
    throw new CryptoServiceError('KEY_MANAGEMENT_ERROR', 'Unwrapped DEK has invalid length.', 500);
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return { cryptoKey, rawBytes };
}

/**
 * Encrypts a structured note payload using AES-256-GCM + fresh 96-bit IV + owner/note AAD.
 * Never falls back to plaintext on failure.
 */
export async function encryptNotePayload(
  plaintextObject: Record<string, unknown>,
  dek: CryptoKey,
  context: {
    userId: string;
    noteId: string;
    keyVersion: number;
    encryptionVersion?: number;
  }
): Promise<EncryptedNoteEnvelope> {
  const encryptionVersion = context.encryptionVersion ?? ENCRYPTION_FORMAT_VERSION;
  const iv = generateIv();
  const aad = buildNoteAad(context.userId, context.noteId, encryptionVersion, context.keyVersion);

  const plaintextBytes = new TextEncoder().encode(JSON.stringify(plaintextObject));

  try {
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      dek,
      plaintextBytes
    );

    return {
      encryptedPayload: bytesToBase64(new Uint8Array(cipherBuf)),
      encryptionIv: bytesToBase64(iv),
      encryptionVersion,
      keyVersion: context.keyVersion
    };
  } catch {
    throw new CryptoServiceError(
      'ENCRYPTION_ERROR',
      'Failed to encrypt note payload. Plaintext fallback is disabled.',
      500
    );
  }
}

/**
 * Decrypts and authenticates an encrypted note payload.
 * Rejects modified ciphertext, tampered IVs, wrong owner IDs, or swapped note IDs.
 */
export async function decryptNotePayload<T = Record<string, unknown>>(
  envelope: EncryptedNoteEnvelope,
  dek: CryptoKey,
  context: {
    userId: string;
    noteId: string;
  }
): Promise<T> {
  const iv = base64ToBytes(envelope.encryptionIv);
  if (iv.byteLength !== IV_LENGTH_BYTES) {
    throw new CryptoServiceError('ENCRYPTION_ERROR', 'Invalid note encryption IV.', 422);
  }

  const ciphertext = base64ToBytes(envelope.encryptedPayload);
  const aad = buildNoteAad(
    context.userId,
    context.noteId,
    envelope.encryptionVersion,
    envelope.keyVersion
  );

  let plaintextBuf: ArrayBuffer;
  try {
    plaintextBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      dek,
      ciphertext
    );
  } catch {
    throw new CryptoServiceError(
      'ENCRYPTION_ERROR',
      'Note decryption or integrity verification failed.',
      422
    );
  }

  try {
    const jsonText = new TextDecoder().decode(plaintextBuf);
    return JSON.parse(jsonText) as T;
  } catch {
    throw new CryptoServiceError('ENCRYPTION_ERROR', 'Decrypted note payload is corrupted.', 422);
  }
}
