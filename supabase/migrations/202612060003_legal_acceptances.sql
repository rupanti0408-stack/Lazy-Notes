-- =============================================================================
-- Lazy Notes — Optional Migration: Versioned Terms of Service Acceptance Audit
-- =============================================================================
-- Records authenticated users' acceptance of versioned Terms of Service.
-- Preserves owner-only RLS; ON DELETE CASCADE ensures clean removal on account deletion.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_legal_acceptances (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('terms_of_service', 'privacy_policy')),
  document_version TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT user_legal_acceptances_unique UNIQUE (user_id, document_type, document_version)
);

CREATE INDEX IF NOT EXISTS idx_user_legal_acceptances_user_id
  ON public.user_legal_acceptances (user_id);

ALTER TABLE public.user_legal_acceptances ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_legal_acceptances'
      AND policyname = 'Users can view own legal acceptances'
  ) THEN
    CREATE POLICY "Users can view own legal acceptances"
      ON public.user_legal_acceptances FOR SELECT
      TO authenticated
      USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_legal_acceptances'
      AND policyname = 'Users can record own legal acceptances'
  ) THEN
    CREATE POLICY "Users can record own legal acceptances"
      ON public.user_legal_acceptances FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

COMMIT;
