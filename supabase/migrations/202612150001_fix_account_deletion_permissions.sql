-- =============================================================================
-- Lazy Notes — Migration: Fix Account Deletion Permissions & Post-Cleanup RPC
-- =============================================================================
-- Purpose:
-- 1. Grant `DELETE` on `public.user_encryption_keys` strictly to `service_role`
--    (fixing HTTP 403 / 42501 during account deletion while keeping `anon` and
--    `authenticated` completely revoked and RLS enabled).
-- 2. Add `public.cleanup_deleted_user_artifacts(p_user_id UUID)` (`SECURITY DEFINER`,
--    executable ONLY by `service_role`) to idempotently purge non-FK `public.api_usage`
--    rows and verify zero residual records remain after `auth.users` deletion.
-- =============================================================================

BEGIN;

-- 1. Restore missing DELETE privilege for service_role only (anon/authenticated stay revoked)
GRANT DELETE ON TABLE public.user_encryption_keys TO service_role;

-- 2. Idempotent post-deletion cleanup & verification RPC (service_role only)
CREATE OR REPLACE FUNCTION public.cleanup_deleted_user_artifacts(
  p_user_id UUID
)
RETURNS TABLE (
  api_usage_deleted INTEGER,
  remaining_notes INTEGER,
  remaining_keys INTEGER,
  remaining_profiles INTEGER,
  remaining_locks INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_usage_deleted INTEGER := 0;
  v_rem_notes INTEGER := 0;
  v_rem_keys INTEGER := 0;
  v_rem_profiles INTEGER := 0;
  v_rem_locks INTEGER := 0;
BEGIN
  -- Remove any non-FK rate-limit usage rows scoped strictly to this user
  DELETE FROM public.api_usage
  WHERE subject_key = 'user:' || p_user_id::TEXT;
  GET DIAGNOSTICS v_usage_deleted = ROW_COUNT;

  -- Idempotent safety sweep (in case any dependent row survived)
  DELETE FROM public.notes WHERE user_id = p_user_id;
  DELETE FROM public.user_encryption_keys WHERE user_id = p_user_id;
  DELETE FROM public.profiles WHERE id = p_user_id;
  DELETE FROM public.api_concurrency_locks WHERE user_id = p_user_id;

  -- Verify zero residual rows remain
  SELECT count(*)::INTEGER INTO v_rem_notes FROM public.notes WHERE user_id = p_user_id;
  SELECT count(*)::INTEGER INTO v_rem_keys FROM public.user_encryption_keys WHERE user_id = p_user_id;
  SELECT count(*)::INTEGER INTO v_rem_profiles FROM public.profiles WHERE id = p_user_id;
  SELECT count(*)::INTEGER INTO v_rem_locks FROM public.api_concurrency_locks WHERE user_id = p_user_id;

  RETURN QUERY SELECT
    v_usage_deleted,
    v_rem_notes,
    v_rem_keys,
    v_rem_profiles,
    v_rem_locks;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_deleted_user_artifacts(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_deleted_user_artifacts(UUID) TO service_role;

COMMIT;
