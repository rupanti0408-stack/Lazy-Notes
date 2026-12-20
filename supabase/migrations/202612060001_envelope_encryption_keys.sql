-- =============================================================================
-- Lazy Notes — Migration: Server-Managed Envelope Encryption Key Table Updates
-- =============================================================================
-- Purpose:
-- 1. Evolve `public.user_encryption_keys` from passphrase-KDF columns to support
--    automatic server-managed AES-256-GCM envelope encryption (KEK/DEK).
-- 2. Add `kek_version` (for zero-downtime Master KEK rotation) and
--    `wrapping_scheme` (for explicit cryptographic format versioning).
-- 3. Revoke direct `anon` and `authenticated` table privileges on
--    `public.user_encryption_keys` so frontend clients can NEVER query or modify
--    wrapped key records directly; only the verified `notes-crypto` Edge Function
--    may provision/read wrapped DEKs strictly scoped to the verified JWT user.
--
-- Note: `public.notes`, `public.profiles`, `auth.users`, existing triggers, and
-- existing RLS policies on `public.notes` and `public.profiles` are NOT modified.
-- =============================================================================

BEGIN;

ALTER TABLE public.user_encryption_keys
  ALTER COLUMN key_salt DROP NOT NULL,
  ALTER COLUMN kdf_parameters DROP NOT NULL,
  ALTER COLUMN kdf_parameters SET DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS kek_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS wrapping_scheme TEXT NOT NULL DEFAULT 'server-envelope-aes256gcm';

-- Ensure one canonical active key row per user for concurrency-safe ON CONFLICT provisioning
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.user_encryption_keys'::regclass
      AND contype IN ('p', 'u')
      AND conkey = ARRAY[
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.user_encryption_keys'::regclass
           AND attname = 'user_id')
      ]
  ) THEN
    ALTER TABLE public.user_encryption_keys
      ADD CONSTRAINT user_encryption_keys_user_id_unique UNIQUE (user_id);
  END IF;
END $$;

-- Prevent direct frontend access to encryption key records (Requirement #7)
REVOKE ALL ON TABLE public.user_encryption_keys FROM anon, authenticated;

COMMIT;
