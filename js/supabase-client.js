/**
 * Lazy Notes — Supabase JavaScript SDK Client Wrapper
 *
 * Security Note:
 * Only the public SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (anon key) belong here.
 * NEVER place SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY, SUPADATA_API_KEY,
 * or Google OAuth Client Secret in frontend code.
 */

(() => {
  'use strict';

  const DEFAULT_CONFIG = {
    SUPABASE_URL: 'https://codwatyyfesuzsixfjtk.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ApvxwZ3HAmtZ4B8AkpkO5w_4sWKZG_1'
  };

  function getConfig() {
    const runtimeConfig = window.__LAZY_NOTES_CONFIG__ || {};
    return {
      url: (runtimeConfig.SUPABASE_URL || DEFAULT_CONFIG.SUPABASE_URL || '').trim(),
      key: (
        runtimeConfig.SUPABASE_PUBLISHABLE_KEY ||
        runtimeConfig.SUPABASE_ANON_KEY ||
        DEFAULT_CONFIG.SUPABASE_PUBLISHABLE_KEY ||
        ''
      ).trim()
    };
  }

  let cachedClient = null;

  function isConfigured() {
    const { url, key } = getConfig();
    if (!url || !key) return false;
    if (url.includes('YOUR_PROJECT_REF') || key.includes('YOUR_SUPABASE_')) return false;
    return /^https?:\/\/.+/i.test(url);
  }

  /**
   * Returns the singleton Supabase client configured with official PKCE session management.
   */
  function getClient() {
    if (cachedClient) return cachedClient;

    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error(
        'Supabase SDK failed to load. Check your internet connection and reload the page.'
      );
    }

    if (!isConfigured()) {
      throw new Error(
        'Supabase backend is not configured yet. Add your SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in js/supabase-client.js.'
      );
    }

    const { url, key } = getConfig();
    cachedClient = window.supabase.createClient(url, key, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    return cachedClient;
  }

  /**
   * Extracts a clean, user-friendly error object from Supabase Functions invocation errors
   * without leaking raw technical HTTP/stack details or tokens to the user.
   */
  async function extractFunctionError(error, fallbackMessage) {
    if (!error) return { message: fallbackMessage, retryable: true, code: 'UNKNOWN', requiresAuth: false };

    if (error.context && typeof error.context.json === 'function') {
      const status = typeof error.context.status === 'number' ? error.context.status : 0;
      try {
        const body = await error.context.json();
        if (body && typeof body.error === 'string' && body.error.trim()) {
          const msg = body.error.trim();
          const isUnauthorized = status === 401 || body.code === 'UNAUTHORIZED';
          const isHighDemand = body.code === 'AI_HIGH_DEMAND' || /HTTP 503|high demand/i.test(msg);
          return {
            message: isUnauthorized
              ? 'Your session has expired. Please sign in again to generate study notes.'
              : isHighDemand
                ? 'Our AI service is experiencing high demand right now. Please try again in a moment.'
                : msg,
            retryable: isUnauthorized ? false : body.retryable !== false,
            code: isUnauthorized ? 'UNAUTHORIZED' : body.code || 'BACKEND_ERROR',
            requiresAuth: isUnauthorized,
            retryAfterSeconds:
              typeof body.retryAfterSeconds === 'number' && body.retryAfterSeconds > 0
                ? body.retryAfterSeconds
                : null,
            quota: body.quota || null
          };
        }
      } catch {
        if (status === 401) {
          return {
            message: 'Please sign in to generate study notes.',
            retryable: false,
            code: 'UNAUTHORIZED',
            requiresAuth: true
          };
        }
      }
    }

    if (
      error.name === 'FunctionsFetchError' ||
      (typeof error.message === 'string' &&
        /failed to fetch|failed to send a request|networkerror|functionsfetcherror/i.test(error.message))
    ) {
      return {
        message:
          'The request timed out or could not reach the Lazy Notes server. Please check your connection and try again.',
        retryable: true,
        code: 'NETWORK_ERROR',
        requiresAuth: false
      };
    }

    if (typeof error.message === 'string' && error.message.trim()) {
      if (/503|high demand|overloaded/i.test(error.message)) {
        return {
          message:
            'Our AI service is experiencing high demand right now. Please try again in a moment.',
          retryable: true,
          code: 'AI_HIGH_DEMAND',
          requiresAuth: false
        };
      }
      if (/non-2xx/i.test(error.message)) {
        return {
          message: 'Our AI service is temporarily busy. Please try again in a moment.',
          retryable: true,
          code: 'BACKEND_ERROR',
          requiresAuth: false
        };
      }
      return {
        message: error.message.trim(),
        retryable: true,
        code: 'BACKEND_ERROR',
        requiresAuth: false
      };
    }

    return { message: fallbackMessage, retryable: true, code: 'UNKNOWN', requiresAuth: false };
  }

  /**
   * Invokes the `validate-url` Supabase Edge Function.
   */
  async function validateYouTubeUrlRemote(url) {
    const client = getClient();
    const { data, error } = await client.functions.invoke('validate-url', {
      body: { url }
    });

    if (error) {
      const info = await extractFunctionError(error, 'Failed to validate YouTube URL.');
      return { valid: false, error: info.message, retryable: info.retryable };
    }

    if (!data || !data.valid) {
      return {
        valid: false,
        error: (data && data.error) || 'Invalid YouTube URL.',
        retryable: false
      };
    }

    return {
      valid: true,
      videoId: data.videoId,
      canonicalUrl: data.canonicalUrl
    };
  }

  /**
   * Invokes the protected `generate-notes` Supabase Edge Function using the
   * authenticated user's verified session access token.
   */
  async function generateStudyNotes(url, options = {}) {
    const client = getClient();
    const {
      data: { session },
      error: sessionError
    } = await client.auth.getSession();

    if (sessionError || !session || !session.access_token) {
      const authErr = new Error('Please sign in to generate AI study notes.');
      authErr.code = 'UNAUTHORIZED';
      authErr.retryable = false;
      authErr.requiresAuth = true;
      throw authErr;
    }

    const body = { url };
    if (options.lang) {
      body.lang = options.lang;
    }

    const { data, error } = await client.functions.invoke('generate-notes', {
      body,
      headers: {
        Authorization: `Bearer ${session.access_token}`
      }
    });

    if (error) {
      const info = await extractFunctionError(
        error,
        'Could not generate study notes right now. Please try again.'
      );
      const err = new Error(info.message);
      err.retryable = info.retryable;
      err.code = info.code;
      err.requiresAuth = info.requiresAuth;
      err.retryAfterSeconds = info.retryAfterSeconds || null;
      err.quota = info.quota || null;
      throw err;
    }

    if (!data || !data.success || !data.notes || !data.meta) {
      const err = new Error(
        (data && data.error) || 'Received an unexpected response from the backend. Please try again.'
      );
      err.retryable = data ? data.retryable !== false : true;
      err.code = (data && data.code) || 'INVALID_RESPONSE';
      err.requiresAuth = Boolean(data && data.code === 'UNAUTHORIZED');
      throw err;
    }

    return data;
  }

  /**
   * Invokes `generate-notes` in unauthenticated guest trial mode (1 free generation per day
   * enforced server-side per hashed IP). Never sends an Authorization header so invalid JWTs
   * remain strictly rejected.
   */
  async function generateGuestStudyNotes(url) {
    if (!isConfigured()) {
      throw new Error('Backend service is not configured yet.');
    }
    const { url: baseUrl, key } = getConfig();
    let res;
    try {
      res = await fetch(`${baseUrl}/functions/v1/generate-notes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: key
        },
        body: JSON.stringify({ url, guestMode: true })
      });
    } catch {
      const netErr = new Error(
        'The request timed out or could not reach the Lazy Notes server. Please check your connection and try again.'
      );
      netErr.code = 'NETWORK_ERROR';
      netErr.retryable = true;
      throw netErr;
    }

    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }

    if (!res.ok || !data || !data.success || !data.notes || !data.meta) {
      const code = (data && data.code) || (res.status === 429 ? 'GUEST_LIMIT_REACHED' : 'BACKEND_ERROR');
      const msg =
        (data && typeof data.error === 'string' && data.error.trim()) ||
        (code === 'GUEST_LIMIT_REACHED'
          ? 'You have used your 1 free guest note generation. Create a free account or log in to generate and save more study notes.'
          : 'Could not generate study notes right now. Please try again in a moment.');
      const err = new Error(msg);
      err.code = code;
      err.retryable = code === 'GUEST_LIMIT_REACHED' ? false : data ? data.retryable !== false : true;
      throw err;
    }

    return data;
  }

  window.LazyNotesBackend = {
    isConfigured,
    getClient,
    validateYouTubeUrlRemote,
    generateStudyNotes,
    generateGuestStudyNotes
  };
})();
