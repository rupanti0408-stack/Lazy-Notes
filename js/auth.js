/**
 * Lazy Notes — Authentication, Session Management & Profile Module
 *
 * Uses official Supabase Auth (PKCE flow) for Google OAuth and Email/Password auth.
 * Retrieves user profile from `public.profiles` (created automatically by the
 * `on_auth_user_created` trigger) without ever creating duplicate profile rows.
 * Never logs access tokens, passwords, or sensitive credentials.
 */

(() => {
  'use strict';

  const authState = {
    initialized: false,
    session: null,
    user: null,
    profile: null,
    recoveryMode: false,
    oauthError: null
  };

  const listeners = new Set();

  function notifyListeners(eventName) {
    const snapshot = getSnapshot();
    listeners.forEach((listener) => {
      try {
        listener(snapshot, eventName);
      } catch {
        // Isolate subscriber errors so auth state stays consistent
      }
    });
  }

  function getSnapshot() {
    return {
      initialized: authState.initialized,
      isAuthenticated: Boolean(authState.session && authState.user),
      user: authState.user,
      profile: authState.profile,
      recoveryMode: authState.recoveryMode,
      oauthError: authState.oauthError,
      pkceVerifierMissing: Boolean(authState.pkceVerifierMissing)
    };
  }

  /**
   * Builds a deployment-friendly, open-redirect-safe callback URL strictly
   * derived from the current application origin and directory path.
   * Never hardcodes localhost or accepts untrusted external redirect targets.
   */
  function getAuthRedirectUrl(targetPage) {
    const origin = window.location.origin;
    if (!origin || origin === 'null' || !/^https?:\/\//i.test(origin)) {
      return undefined;
    }
    const pathname = window.location.pathname || '/';
    const lastSlash = pathname.lastIndexOf('/');
    const baseDir = lastSlash >= 0 ? pathname.slice(0, lastSlash + 1) : '/';
    if (typeof targetPage === 'string' && /^[a-z0-9_-]+\.html$/i.test(targetPage.trim())) {
      return `${origin}${baseDir}${targetPage.trim()}`;
    }
    const safePath = pathname.endsWith('.html')
      ? pathname
      : pathname.endsWith('/')
        ? pathname
        : `${pathname}/`;
    return `${origin}${safePath}`;
  }

  const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  const MAX_AVATAR_DATA_URL_LEN = 120000;

  /**
   * Sanitizes a profile avatar URL so only safe https:// URLs or
   * compact raster image data URLs (PNG/JPEG/WebP, never SVG) are rendered.
   */
  function sanitizeAvatarUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (trimmed.length <= MAX_AVATAR_DATA_URL_LEN && SAFE_AVATAR_DATA_URL_RE.test(trimmed)) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return parsed.href;
      }
      return '';
    } catch {
      return '';
    }
  }

  function sanitizeDisplayName(rawName, fallbackEmail) {
    if (typeof rawName === 'string' && rawName.trim()) {
      return rawName.replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    if (typeof fallbackEmail === 'string' && fallbackEmail.includes('@')) {
      return fallbackEmail.split('@')[0].slice(0, 40);
    }
    return 'Lazy Notes User';
  }

  /**
   * Extracts an explicit server-provided cooldown interval (in seconds) when
   * present in a Supabase Auth error (e.g., "For security purposes, you can
   * only request this after 45 seconds."). Returns null if unavailable.
   */
  function parseRetryAfterSeconds(error) {
    if (!error) return null;
    if (typeof error.retryAfterSeconds === 'number' && error.retryAfterSeconds > 0) {
      return Math.ceil(error.retryAfterSeconds);
    }
    const raw = typeof error.message === 'string' ? error.message : '';
    const secMatch = raw.match(/(?:after|in|wait)\s+(\d+)\s*seconds?/i);
    if (secMatch && secMatch[1]) {
      const secs = Number.parseInt(secMatch[1], 10);
      if (Number.isFinite(secs) && secs > 0 && secs <= 3600) return secs;
    }
    return null;
  }

  /**
   * Centralized OTP error mapper shared across signup verification,
   * forgot password recovery, and account settings OTP reset.
   * Supabase may return `otp_expired` for both incorrect and expired codes,
   * so ambiguous cases never falsely claim a code has expired.
   */
  function mapOtpError(error) {
    const raw = (error && typeof error.message === 'string' ? error.message : '').trim();
    const code = (error && typeof error.code === 'string' ? error.code : '').trim().toLowerCase();
    const status = error && typeof error.status === 'number' ? error.status : 0;

    const retrySecs = parseRetryAfterSeconds(error);
    if (retrySecs && (status === 429 || /rate limit|too many|security purposes|only request this after/i.test(raw))) {
      return `Too many verification attempts. Please wait ${retrySecs} seconds before trying again.`;
    }
    if (
      status === 429 ||
      code === 'over_request_rate_limit' ||
      code === 'over_email_send_rate_limit' ||
      /rate limit|too many requests|too many attempts/i.test(raw)
    ) {
      return 'Too many verification attempts. Please wait a moment before trying again.';
    }
    if (/failed to fetch|network|timed out|timeout/i.test(raw)) {
      return 'Network error while verifying your code. Please check your connection and try again.';
    }
    // Ambiguous Supabase otp_expired / "expired or is invalid" covers BOTH wrong & expired codes
    if (
      code === 'otp_expired' ||
      code === 'otp_disabled' ||
      /expired or is invalid|invalid or expired|token has expired|otp has expired|code has expired/i.test(raw)
    ) {
      return "That code didn't work. Please check it or request a new one.";
    }
    if (/token is invalid|invalid token|invalid otp|invalid verification/i.test(raw)) {
      return 'Incorrect verification code. Please check the code and try again.';
    }
    return "That code didn't work. Please check it or request a new one.";
  }

  function createOtpError(error) {
    const wrapped = new Error(mapOtpError(error));
    if (error && typeof error.code === 'string' && error.code.trim()) {
      wrapped.code = error.code.trim();
    }
    if (error && typeof error.status === 'number') {
      wrapped.status = error.status;
    }
    const retrySecs = parseRetryAfterSeconds(error);
    if (retrySecs) {
      wrapped.retryAfterSeconds = retrySecs;
    }
    return wrapped;
  }

  /**
   * Maps raw Supabase Auth errors to clear, accurate user-friendly messages.
   */
  function mapAuthError(error, fallback) {
    const raw = (error && typeof error.message === 'string' ? error.message : '').trim();
    const code = (error && typeof error.code === 'string' ? error.code : '').trim().toLowerCase();
    const status = error && typeof error.status === 'number' ? error.status : 0;

    if (code === 'over_email_send_rate_limit' || /email rate limit/i.test(raw)) {
      return 'Too many confirmation emails have been sent recently. Please wait before trying again with email, or sign in immediately using Continue with Google.';
    }

    const retrySecs = parseRetryAfterSeconds(error);
    if (retrySecs && (status === 429 || /rate limit|too many|security purposes|only request this after/i.test(raw))) {
      return `Too many authentication attempts. Please wait ${retrySecs} seconds before trying again.`;
    }

    if (
      status === 429 ||
      code === 'over_request_rate_limit' ||
      code === 'over_sms_send_rate_limit' ||
      /rate limit|too many requests/i.test(raw)
    ) {
      return 'Too many authentication attempts. Please wait a moment before trying again.';
    }

    if (!raw) return fallback;

    if (/invalid login credentials/i.test(raw)) {
      return 'Incorrect email or password. Please check your credentials and try again.';
    }
    if (/email not confirmed/i.test(raw)) {
      return 'Please verify your email address using the verification code sent to your inbox before signing in.';
    }
    if (
      code === 'otp_expired' ||
      code === 'otp_disabled' ||
      /token has expired|otp has expired|code has expired|expired or is invalid|token is invalid|invalid token|invalid otp|invalid verification/i.test(raw)
    ) {
      return mapOtpError(error);
    }
    if (/user already registered|already exists/i.test(raw)) {
      return 'An account with this email already exists. Try logging in instead.';
    }
    if (/password should be at least/i.test(raw)) {
      return 'Password must be at least 8 characters long.';
    }
    if (/access_denied|cancelled|canceled/i.test(raw)) {
      return 'Google sign-in was cancelled. You can try again anytime.';
    }
    if (/failed to fetch|network/i.test(raw)) {
      return 'Network error while connecting to authentication service. Check your connection.';
    }
    return raw;
  }

  /**
   * Builds a sanitized Error carrying structured rate-limit metadata (`code`, `status`, `retryAfterSeconds`).
   */
  function createAuthError(error, fallback) {
    const wrapped = new Error(mapAuthError(error, fallback));
    if (error && typeof error.code === 'string' && error.code.trim()) {
      wrapped.code = error.code.trim();
    }
    if (error && typeof error.status === 'number') {
      wrapped.status = error.status;
    }
    const retrySecs = parseRetryAfterSeconds(error);
    if (retrySecs) {
      wrapped.retryAfterSeconds = retrySecs;
    }
    return wrapped;
  }

  /**
   * Inspects OAuth / recovery callback query & hash parameters for errors
   * (e.g., user cancelled Google Sign-In) and cleans sensitive query fragments from the URL.
   */
  function inspectCallbackErrors() {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(
      window.location.hash.startsWith('#') ? window.location.hash.slice(1) : ''
    );

    const errorCode = searchParams.get('error') || hashParams.get('error');
    const errorDesc =
      searchParams.get('error_description') || hashParams.get('error_description');

    if (errorCode || errorDesc) {
      authState.oauthError = mapAuthError(
        { message: errorDesc || errorCode },
        'Authentication could not be completed. Please try again.'
      );
      cleanAuthUrlParams();
    }
  }

  function cleanAuthUrlParams() {
    try {
      const url = new URL(window.location.href);
      const authQueryKeys = [
        'code',
        'state',
        'error',
        'error_code',
        'error_description',
        'type'
      ];
      let changed = false;
      authQueryKeys.forEach((key) => {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      });

      const hash = url.hash || '';
      if (/access_token=|refresh_token=|error=|type=recovery/i.test(hash)) {
        url.hash = '';
        changed = true;
      }

      if (changed) {
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history API restrictions in non-HTTP contexts
    }
  }

  function getConnectedProviders(user) {
    const providerSet = new Set();
    if (user && Array.isArray(user.identities)) {
      user.identities.forEach((ident) => {
        if (ident && typeof ident.provider === 'string' && ident.provider.trim()) {
          providerSet.add(ident.provider.trim().toLowerCase());
        }
      });
    }
    if (user && user.app_metadata && Array.isArray(user.app_metadata.providers)) {
      user.app_metadata.providers.forEach((p) => {
        if (typeof p === 'string' && p.trim()) providerSet.add(p.trim().toLowerCase());
      });
    }
    if (user && user.app_metadata && typeof user.app_metadata.provider === 'string') {
      providerSet.add(user.app_metadata.provider.trim().toLowerCase());
    }
    const providers = [...providerSet];
    return {
      providers,
      hasPassword: providerSet.has('email'),
      hasGoogle: providerSet.has('google')
    };
  }

  /**
   * Fetches the authenticated user's profile from `public.profiles` (respecting RLS).
   * Never inserts duplicate profile records; relies on the `on_auth_user_created` DB trigger.
   * Preserves user-edited `public.profiles` values across subsequent Google logins.
   */
  // Deduplicate concurrent profile fetches & cache briefly per user to avoid redundant network hits
  const inFlightProfileLoads = new Map();
  let cachedProfileEntry = null; // { userId, profile, fetchedAt }
  const PROFILE_CACHE_TTL_MS = 15_000;

  function clearProfileCache() {
    cachedProfileEntry = null;
    inFlightProfileLoads.clear();
  }

  async function loadUserProfile(user, options = {}) {
    if (!user || !user.id) return null;

    const forceRefresh = Boolean(options.forceRefresh);
    if (
      !forceRefresh &&
      cachedProfileEntry &&
      cachedProfileEntry.userId === user.id &&
      Date.now() - cachedProfileEntry.fetchedAt < PROFILE_CACHE_TTL_MS
    ) {
      return cachedProfileEntry.profile;
    }

    if (inFlightProfileLoads.has(user.id)) {
      return inFlightProfileLoads.get(user.id);
    }

    const fetchPromise = (async () => {
      const meta = user.user_metadata || {};
      const providerInfo = getConnectedProviders(user);
      const fallbackProfile = {
        id: user.id,
        fullName: sanitizeDisplayName(meta.full_name || meta.name, user.email),
        avatarUrl: sanitizeAvatarUrl(meta.avatar_url || meta.picture),
        email: typeof user.email === 'string' ? user.email : '',
        createdAt: user.created_at || null,
        providers: providerInfo.providers,
        hasPassword: providerInfo.hasPassword,
        hasGoogle: providerInfo.hasGoogle
      };

      try {
        const client = window.LazyNotesBackend.getClient();
        const { data, error } = await client
          .from('profiles')
          .select('id, full_name, avatar_url, created_at')
          .eq('id', user.id)
          .maybeSingle();

        const resolved =
          error || !data
            ? fallbackProfile
            : {
                id: data.id || user.id,
                fullName: sanitizeDisplayName(data.full_name || meta.full_name || meta.name, user.email),
                avatarUrl:
                  data.avatar_url === ''
                    ? ''
                    : sanitizeAvatarUrl(data.avatar_url || meta.avatar_url || meta.picture),
                email: typeof user.email === 'string' ? user.email : '',
                createdAt: user.created_at || data.created_at || null,
                providers: providerInfo.providers,
                hasPassword: providerInfo.hasPassword,
                hasGoogle: providerInfo.hasGoogle
              };

        cachedProfileEntry = {
          userId: user.id,
          profile: resolved,
          fetchedAt: Date.now()
        };
        return resolved;
      } catch {
        return fallbackProfile;
      } finally {
        inFlightProfileLoads.delete(user.id);
      }
    })();

    inFlightProfileLoads.set(user.id, fetchPromise);
    return fetchPromise;
  }

  async function applySession(session, eventName) {
    const prevUserId = authState.user ? authState.user.id : null;
    authState.session = session || null;
    authState.user = session && session.user ? session.user : null;
    const nextUserId = authState.user ? authState.user.id : null;

    if (eventName === 'PASSWORD_RECOVERY') {
      authState.recoveryMode = true;
    } else if (eventName === 'SIGNED_OUT') {
      authState.recoveryMode = false;
      authState.profile = null;
      clearProfileCache();
    }

    if (prevUserId && nextUserId !== prevUserId) {
      clearProfileCache();
    }

    if (authState.user) {
      authState.profile = await loadUserProfile(authState.user);
      cleanAuthUrlParams();
    } else {
      authState.profile = null;
      clearProfileCache();
    }

    notifyListeners(eventName);
  }

  /**
   * Initializes session detection, URL callback handling, and auth state listener.
   */
  async function init() {
    if (authState.initialized) return getSnapshot();

    inspectCallbackErrors();

    if (!window.LazyNotesBackend || !window.LazyNotesBackend.isConfigured()) {
      authState.initialized = true;
      notifyListeners('INITIAL_SESSION');
      return getSnapshot();
    }

    const client = window.LazyNotesBackend.getClient();

    client.auth.onAuthStateChange((event, session) => {
      // Defer async profile lookup outside the synchronous auth callback lock
      setTimeout(() => {
        applySession(session, event);
      }, 0);
    });

    try {
      const {
        data: { session },
        error
      } = await client.auth.getSession();

      if (error) {
        authState.session = null;
        authState.user = null;
        authState.profile = null;
        const msg = typeof error.message === 'string' ? error.message : '';
        if (/code verifier|pkce/i.test(msg)) {
          authState.pkceVerifierMissing = true;
        }
      } else if (session) {
        await applySession(session, 'INITIAL_SESSION');
      } else {
        // Explicit PKCE fallback: if ?code= is still present and getSession() returned null,
        // attempt exchangeCodeForSession to surface exact PKCE state cleanly.
        const urlParams = new URLSearchParams(window.location.search);
        const pkceCode = urlParams.get('code');
        if (pkceCode && typeof client.auth.exchangeCodeForSession === 'function') {
          const { data: exData, error: exErr } = await client.auth.exchangeCodeForSession(pkceCode);
          if (!exErr && exData && exData.session) {
            await applySession(exData.session, 'SIGNED_IN');
          } else {
            const exMsg = exErr && typeof exErr.message === 'string' ? exErr.message : '';
            if (/code verifier|pkce|both auth code and code verifier/i.test(exMsg)) {
              authState.pkceVerifierMissing = true;
              cleanAuthUrlParams();
            }
          }
        } else {
          await applySession(null, 'INITIAL_SESSION');
        }
      }
    } catch {
      authState.session = null;
      authState.user = null;
      authState.profile = null;
    }

    authState.initialized = true;
    notifyListeners('INITIALIZED');
    return getSnapshot();
  }

  async function signInWithGoogle() {
    const client = window.LazyNotesBackend.getClient();
    const redirectTo = getAuthRedirectUrl('auth-callback.html');
    const options = redirectTo ? { redirectTo } : {};

    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options
    });

    if (error) {
      throw new Error(mapAuthError(error, 'Could not start Google Sign-In. Please try again.'));
    }
  }

  async function signUpWithEmail({ fullName, email, password }) {
    const client = window.LazyNotesBackend.getClient();
    const cleanName = sanitizeDisplayName(fullName, email);

    let timeoutId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Account creation timed out. Please check your connection and try again.'));
      }, 20000);
    });

    let response;
    try {
      response = await Promise.race([
        client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: cleanName,
              terms_version_accepted: '1.0'
            }
          }
        }),
        timeoutPromise
      ]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const { data, error } = response || {};

    if (error) {
      throw createAuthError(error, 'Registration failed. Please try again.');
    }

    if (data && data.session && data.user) {
      await applySession(data.session, 'SIGNED_IN');
      recordTermsAcceptance(data.user.id, '1.0').catch(() => {});
    }

    const alreadyRegisteredHint = Boolean(
      data &&
      data.user &&
      !data.session &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    );
    const needsEmailVerification = Boolean(data && data.user && !data.session);
    return {
      user: data ? data.user : null,
      session: data ? data.session : null,
      needsEmailVerification,
      alreadyRegisteredHint
    };
  }

  async function signInWithEmail({ email, password }) {
    const client = window.LazyNotesBackend.getClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password
    });

    if (error) {
      throw createAuthError(error, 'Sign in failed. Please check your email and password.');
    }

    if (data && data.session) {
      await applySession(data.session, 'SIGNED_IN');
    }
    return data;
  }

  async function sendPasswordReset(email) {
    const client = window.LazyNotesBackend.getClient();
    const redirectTo = getAuthRedirectUrl('reset-password.html');
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      ...(redirectTo ? { redirectTo } : {})
    });

    if (error) {
      throw createAuthError(error, 'Could not send password reset email. Please try again.');
    }
  }

  async function sendRecoveryOtp(email) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!cleanEmail) {
      throw new Error('Please enter your email address.');
    }
    const client = window.LazyNotesBackend.getClient();

    let timeoutId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Request timed out. Please check your connection and try again.'));
      }, 20000);
    });

    let response;
    try {
      response = await Promise.race([
        client.auth.resetPasswordForEmail(cleanEmail),
        timeoutPromise
      ]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const { error } = response || {};
    if (error) {
      throw createAuthError(error, 'Could not send recovery code. Please try again.');
    }
    return { sent: true };
  }

  async function verifyRecoveryOtp({ email, token }) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanToken = typeof token === 'string' ? token.replace(/\s+/g, '').trim() : '';
    if (!cleanEmail) {
      throw new Error('Missing email address. Please start password recovery again.');
    }
    if (!cleanToken) {
      throw new Error('Please enter the verification code from your email.');
    }

    const client = window.LazyNotesBackend.getClient();
    // Mark recoveryMode BEFORE verifyOtp triggers onAuthStateChange so listeners never redirect to dashboard
    authState.recoveryMode = true;

    let timeoutId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Verification timed out. Please check your connection and try again.'));
      }, 20000);
    });

    let response;
    try {
      response = await Promise.race([
        client.auth.verifyOtp({
          email: cleanEmail,
          token: cleanToken,
          type: 'recovery'
        }),
        timeoutPromise
      ]);
    } catch (err) {
      authState.recoveryMode = false;
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const { data, error } = response || {};
    if (error) {
      authState.recoveryMode = false;
      throw createOtpError(error);
    }

    if (!data || !data.session || !data.user) {
      authState.recoveryMode = false;
      throw new Error('Could not establish a valid recovery session. Please request a new code.');
    }

    await applySession(data.session, 'PASSWORD_RECOVERY');
    return {
      user: data.user,
      session: data.session
    };
  }

  async function clearRecoverySession() {
    const hadSession = Boolean(authState.session || authState.recoveryMode);
    authState.recoveryMode = false;
    if (!hadSession) return;
    try {
      const client = window.LazyNotesBackend.getClient();
      await client.auth.signOut();
    } catch {
      // Proceed to clear local state cleanly
    }
    authState.session = null;
    authState.user = null;
    authState.profile = null;
    notifyListeners('SIGNED_OUT');
  }

  async function updatePassword(newPassword) {
    const client = window.LazyNotesBackend.getClient();
    const { data, error } = await client.auth.updateUser({ password: newPassword });

    if (error) {
      throw new Error(mapAuthError(error, 'Could not update your password. Please try again.'));
    }

    authState.recoveryMode = false;
    notifyListeners('USER_UPDATED');
    return data;
  }

  async function updateProfile({ fullName, avatarUrl }) {
    if (!authState.user || !authState.user.id) {
      throw new Error('Please sign in to update your profile.');
    }

    const cleanName = typeof fullName === 'string' ? fullName.replace(/\s+/g, ' ').trim() : '';
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new Error('Display name must be between 2 and 80 characters.');
    }

    const rawAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
    let safeAvatar = '';
    if (rawAvatar) {
      safeAvatar = sanitizeAvatarUrl(rawAvatar);
      if (!safeAvatar) {
        throw new Error('Please choose a valid PNG, JPEG, or WebP profile picture.');
      }
    }

    const client = window.LazyNotesBackend.getClient();
    const { data, error } = await client
      .from('profiles')
      .update({
        full_name: cleanName,
        avatar_url: safeAvatar,
        updated_at: new Date().toISOString()
      })
      .eq('id', authState.user.id)
      .select('id, full_name, avatar_url, created_at')
      .single();

    if (error) {
      throw new Error(mapAuthError(error, 'Could not update your profile. Please try again.'));
    }

    authState.profile = {
      ...(authState.profile || {}),
      id: data.id || authState.user.id,
      fullName: sanitizeDisplayName(data.full_name, authState.user.email),
      avatarUrl: data.avatar_url ? sanitizeAvatarUrl(data.avatar_url) : '',
      email: typeof authState.user.email === 'string' ? authState.user.email : ''
    };
    cachedProfileEntry = {
      userId: authState.user.id,
      profile: authState.profile,
      fetchedAt: Date.now()
    };

    notifyListeners('PROFILE_UPDATED');
    return authState.profile;
  }

  async function reauthenticateWithPassword(currentPassword) {
    if (!authState.user || !authState.user.email) {
      throw new Error('Active email session required.');
    }
    if (!currentPassword) {
      throw new Error('Please enter your current password to verify your identity.');
    }
    const client = window.LazyNotesBackend.getClient();
    const { error } = await client.auth.signInWithPassword({
      email: authState.user.email,
      password: currentPassword
    });
    if (error) {
      throw new Error('Current password is incorrect.');
    }
    return true;
  }

  async function deleteAccount({ confirmation, currentPassword }) {
    const client = window.LazyNotesBackend.getClient();
    const {
      data: { session },
      error: sessionError
    } = await client.auth.getSession();

    if (sessionError || !session || !session.access_token) {
      throw new Error('Your session has expired. Please sign in again before deleting your account.');
    }

    const { data, error } = await client.functions.invoke('delete-account', {
      body: {
        confirmation,
        ...(currentPassword ? { currentPassword } : {})
      },
      headers: {
        Authorization: `Bearer ${session.access_token}`
      }
    });

    if (error) {
      let msg = 'Account deletion failed. Please try again.';
      if (error.context && typeof error.context.json === 'function') {
        try {
          const parsed = await error.context.json();
          if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
            msg = parsed.error.trim();
          }
        } catch {
          // ignore
        }
      }
      throw new Error(msg);
    }

    if (!data || !data.success) {
      throw new Error((data && data.error) || 'Account deletion could not be completed.');
    }

    // Terminate local session and notify all subscribers to clear private state
    try {
      await client.auth.signOut({ scope: 'local' });
    } catch {
      // ignore if user is already removed server-side
    }

    authState.session = null;
    authState.user = null;
    authState.profile = null;
    authState.recoveryMode = false;
    notifyListeners('SIGNED_OUT');
    return data;
  }

  async function recordTermsAcceptance(userId, version = '1.0') {
    if (!userId) return;
    try {
      const client = window.LazyNotesBackend.getClient();
      await client.from('user_legal_acceptances').upsert(
        {
          user_id: userId,
          document_type: 'terms_of_service',
          document_version: version
        },
        { onConflict: 'user_id,document_type,document_version', ignoreDuplicates: true }
      );
    } catch {
      // Non-blocking if optional legal_acceptances migration has not been applied yet
    }
  }

  async function verifyEmailOtp({ email, token }) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanToken = typeof token === 'string' ? token.replace(/\s+/g, '').trim() : '';
    if (!cleanEmail) {
      throw new Error('Missing email address. Please return to sign up and try again.');
    }
    if (!cleanToken) {
      throw new Error('Please enter the verification code from your email.');
    }

    const client = window.LazyNotesBackend.getClient();
    let timeoutId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Verification timed out. Please check your connection and try again.'));
      }, 20000);
    });

    let response;
    try {
      response = await Promise.race([
        client.auth.verifyOtp({
          email: cleanEmail,
          token: cleanToken,
          type: 'email'
        }),
        timeoutPromise
      ]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const { data, error } = response || {};
    if (error) {
      throw createOtpError(error);
    }

    if (!data || !data.session || !data.user) {
      throw new Error('Verification did not create a session. Please request a new code and try again.');
    }

    await applySession(data.session, 'SIGNED_IN');
    recordTermsAcceptance(data.user.id, '1.0').catch(() => {});

    return {
      user: data.user,
      session: data.session
    };
  }

  async function resendSignupOtp(email) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!cleanEmail) {
      throw new Error('Please enter your email address to request a new verification code.');
    }
    const client = window.LazyNotesBackend.getClient();

    let timeoutId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Request timed out. Please check your connection and try again.'));
      }, 20000);
    });

    let response;
    try {
      response = await Promise.race([
        client.auth.resend({
          type: 'signup',
          email: cleanEmail
        }),
        timeoutPromise
      ]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const { error } = response || {};
    if (error) {
      throw createAuthError(error, 'Could not resend verification code. Please try again.');
    }
    return { sent: true };
  }

  async function resendVerificationEmail(email) {
    return resendSignupOtp(email);
  }

  async function signOut() {
    const client = window.LazyNotesBackend.getClient();
    const { error } = await client.auth.signOut();

    authState.session = null;
    authState.user = null;
    authState.profile = null;
    authState.recoveryMode = false;
    notifyListeners('SIGNED_OUT');

    if (error) {
      throw new Error(mapAuthError(error, 'Sign out encountered an issue, but your local session was cleared.'));
    }
  }

  function clearOAuthError() {
    authState.oauthError = null;
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  window.LazyNotesAuth = {
    init,
    getSnapshot,
    isAuthenticated: () => Boolean(authState.session && authState.user),
    getAuthRedirectUrl,
    signInWithGoogle,
    signUpWithEmail,
    verifyEmailOtp,
    resendSignupOtp,
    resendVerificationEmail,
    signInWithEmail,
    sendPasswordReset,
    sendRecoveryOtp,
    verifyRecoveryOtp,
    clearRecoverySession,
    updatePassword,
    updateProfile,
    reauthenticateWithPassword,
    deleteAccount,
    signOut,
    clearOAuthError,
    mapOtpError,
    subscribe
  };
})();
