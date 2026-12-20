-- =============================================================================
-- Lazy Notes — Migration: Persistent PostgreSQL Rate Limiting & Concurrency Locks
-- =============================================================================
-- Purpose:
-- 1. Create `public.api_usage` for atomic, multi-isolate fixed-window counters
--    (minute, hour, day) with zero plaintext URLs or note content.
-- 2. Create `public.api_concurrency_locks` for per-user active generation locks
--    with automatic TTL expiration (safe recovery on crash/timeout).
-- 3. Lock down direct table access from `PUBLIC`, `anon`, and `authenticated`.
-- 4. Provide atomic `SECURITY DEFINER` RPCs executable ONLY by `service_role`.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.api_usage (
  id BIGSERIAL PRIMARY KEY,
  subject_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  window_type TEXT NOT NULL CHECK (window_type IN ('minute', 'hour', 'day')),
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT api_usage_unique_window UNIQUE (subject_key, endpoint, window_type, window_start)
);

CREATE INDEX IF NOT EXISTS idx_api_usage_expires_at
  ON public.api_usage (expires_at);
CREATE INDEX IF NOT EXISTS idx_api_usage_subject_endpoint
  ON public.api_usage (subject_key, endpoint, window_type);

CREATE TABLE IF NOT EXISTS public.api_concurrency_locks (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL DEFAULT 'generate-notes',
  lock_token UUID NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_concurrency_locks_expires_at
  ON public.api_concurrency_locks (expires_at);

-- Lock down direct table access (prevent users from reading/modifying usage counters)
ALTER TABLE public.api_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_concurrency_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.api_usage FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.api_concurrency_locks FROM PUBLIC, anon, authenticated;

-- Atomic fixed-window counter check-and-increment RPC
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_subject_key TEXT,
  p_endpoint TEXT,
  p_window_type TEXT,
  p_limit INTEGER
)
RETURNS TABLE (
  allowed BOOLEAN,
  current_count INTEGER,
  remaining INTEGER,
  retry_after_seconds INTEGER,
  window_reset_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_window_start TIMESTAMPTZ;
  v_window_end TIMESTAMPTZ;
  v_count INTEGER;
BEGIN
  IF p_window_type = 'minute' THEN
    v_window_start := date_trunc('minute', v_now);
    v_window_end := v_window_start + INTERVAL '1 minute';
  ELSIF p_window_type = 'hour' THEN
    v_window_start := date_trunc('hour', v_now);
    v_window_end := v_window_start + INTERVAL '1 hour';
  ELSIF p_window_type = 'day' THEN
    v_window_start := date_trunc('day', v_now);
    v_window_end := v_window_start + INTERVAL '1 day';
  ELSE
    RAISE EXCEPTION 'Invalid window_type: %', p_window_type;
  END IF;

  -- Opportunistic cleanup of expired rows (~2% of calls)
  IF random() < 0.02 THEN
    DELETE FROM public.api_usage WHERE expires_at < v_now;
  END IF;

  INSERT INTO public.api_usage (
    subject_key, endpoint, window_type, window_start, request_count, expires_at, updated_at
  )
  VALUES (
    p_subject_key, p_endpoint, p_window_type, v_window_start, 1, v_window_end + INTERVAL '1 hour', v_now
  )
  ON CONFLICT (subject_key, endpoint, window_type, window_start)
  DO UPDATE SET
    request_count = public.api_usage.request_count + 1,
    updated_at = v_now
  WHERE public.api_usage.request_count < p_limit
  RETURNING public.api_usage.request_count INTO v_count;

  IF v_count IS NOT NULL THEN
    RETURN QUERY SELECT
      TRUE,
      v_count,
      GREATEST(0, p_limit - v_count),
      0,
      v_window_end;
  ELSE
    SELECT u.request_count INTO v_count
    FROM public.api_usage u
    WHERE u.subject_key = p_subject_key
      AND u.endpoint = p_endpoint
      AND u.window_type = p_window_type
      AND u.window_start = v_window_start;

    RETURN QUERY SELECT
      FALSE,
      COALESCE(v_count, p_limit),
      0,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_window_end - v_now)))::INTEGER),
      v_window_end;
  END IF;
END;
$$;

-- Atomic per-user concurrency lock acquire RPC (safely reclaims expired locks)
CREATE OR REPLACE FUNCTION public.acquire_generation_lock(
  p_user_id UUID,
  p_lock_token UUID,
  p_ttl_seconds INTEGER DEFAULT 150
)
RETURNS TABLE (
  acquired BOOLEAN,
  retry_after_seconds INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_expires TIMESTAMPTZ := v_now + make_interval(secs => GREATEST(30, LEAST(p_ttl_seconds, 300)));
  v_existing_expires TIMESTAMPTZ;
  v_locked BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.api_concurrency_locks (user_id, endpoint, lock_token, acquired_at, expires_at)
  VALUES (p_user_id, 'generate-notes', p_lock_token, v_now, v_expires)
  ON CONFLICT (user_id)
  DO UPDATE SET
    lock_token = EXCLUDED.lock_token,
    acquired_at = v_now,
    expires_at = v_expires
  WHERE public.api_concurrency_locks.expires_at < v_now
  RETURNING TRUE INTO v_locked;

  IF COALESCE(v_locked, FALSE) THEN
    RETURN QUERY SELECT TRUE, 0;
  ELSE
    SELECT l.expires_at INTO v_existing_expires
    FROM public.api_concurrency_locks l
    WHERE l.user_id = p_user_id;

    RETURN QUERY SELECT
      FALSE,
      GREATEST(
        5,
        LEAST(60, CEIL(EXTRACT(EPOCH FROM (COALESCE(v_existing_expires, v_now + INTERVAL '15 seconds') - v_now)))::INTEGER)
      );
  END IF;
END;
$$;

-- Safe token-matched concurrency lock release RPC
CREATE OR REPLACE FUNCTION public.release_generation_lock(
  p_user_id UUID,
  p_lock_token UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.api_concurrency_locks
  WHERE user_id = p_user_id AND lock_token = p_lock_token;
END;
$$;

-- Read-only quota status RPC for frontend quota indicator
CREATE OR REPLACE FUNCTION public.get_generation_quota_status(
  p_subject_key TEXT,
  p_hourly_limit INTEGER,
  p_daily_limit INTEGER
)
RETURNS TABLE (
  hourly_used INTEGER,
  hourly_remaining INTEGER,
  hourly_reset_at TIMESTAMPTZ,
  daily_used INTEGER,
  daily_remaining INTEGER,
  daily_reset_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_hour_start TIMESTAMPTZ := date_trunc('hour', v_now);
  v_day_start TIMESTAMPTZ := date_trunc('day', v_now);
  v_h_used INTEGER := 0;
  v_d_used INTEGER := 0;
BEGIN
  SELECT COALESCE(u.request_count, 0) INTO v_h_used
  FROM public.api_usage u
  WHERE u.subject_key = p_subject_key AND u.endpoint = 'generate-notes'
    AND u.window_type = 'hour' AND u.window_start = v_hour_start;

  SELECT COALESCE(u.request_count, 0) INTO v_d_used
  FROM public.api_usage u
  WHERE u.subject_key = p_subject_key AND u.endpoint = 'generate-notes'
    AND u.window_type = 'day' AND u.window_start = v_day_start;

  RETURN QUERY SELECT
    COALESCE(v_h_used, 0),
    GREATEST(0, p_hourly_limit - COALESCE(v_h_used, 0)),
    v_hour_start + INTERVAL '1 hour',
    COALESCE(v_d_used, 0),
    GREATEST(0, p_daily_limit - COALESCE(v_d_used, 0)),
    v_day_start + INTERVAL '1 day';
END;
$$;

-- Restrict RPC execution strictly to service_role (Edge Functions only)
REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.acquire_generation_lock(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_generation_lock(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_generation_quota_status(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.acquire_generation_lock(UUID, UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_generation_lock(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_generation_quota_status(TEXT, INTEGER, INTEGER) TO service_role;

COMMIT;
