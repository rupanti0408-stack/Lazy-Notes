/**
 * Lazy Notes — Frontend Route Guard & Open-Redirect Protection
 *
 * Security Notes:
 * - Frontend route guards are strictly for navigation UX; all backend APIs and RLS
 *   independently enforce JWT verification and resource ownership.
 * - `sanitizeNextUrl` strictly allowlists known internal workspace pages to eliminate
 *   open-redirect vulnerabilities (`//evil.com`, `https://...`, `javascript:...`).
 */

(() => {
  'use strict';

  const POST_AUTH_NEXT_KEY = 'lazy-notes-post-auth-next';

  const ALLOWED_PROTECTED_PAGES = new Set([
    'dashboard.html',
    'generate.html',
    'my-notes.html',
    'favourites.html',
    'settings.html'
  ]);

  const SAFE_NOTE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /**
   * Validates an internal post-login destination. Rejects external URLs, protocol-relative
   * URLs, traversal attempts, and unknown paths.
   */
  function sanitizeNextUrl(rawNext, fallback = 'generate.html') {
    if (typeof rawNext !== 'string' || !rawNext.trim()) {
      return fallback;
    }

    const trimmed = rawNext.trim();
    if (
      trimmed.startsWith('//') ||
      trimmed.includes('\\') ||
      /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
      trimmed.includes('..')
    ) {
      return fallback;
    }

    const withoutLeadingSlash = trimmed.replace(/^\/+/, '');
    const [pathPart, queryPart] = withoutLeadingSlash.split('?');
    // Pages serves extensionless routes. Keep one canonical allowlist for both hosts.
    const page = (pathPart || '').trim().toLowerCase();
    const filename = page.endsWith('.html') ? page : page + '.html';

    if (!ALLOWED_PROTECTED_PAGES.has(filename)) {
      return fallback;
    }

    if (queryPart && filename === 'generate.html') {
      const params = new URLSearchParams(queryPart);
      const noteId = params.get('noteId');
      if (noteId && SAFE_NOTE_ID_RE.test(noteId.trim())) {
        return `${filename}?noteId=${encodeURIComponent(noteId.trim())}`;
      }
    }

    return filename;
  }

  function getCurrentRelativeRoute() {
    const pathname = window.location.pathname || '';
    const filename = pathname.split('/').pop() || 'dashboard.html';
    const candidate = `${filename}${window.location.search || ''}`;
    return sanitizeNextUrl(candidate, 'dashboard.html');
  }

  function storePostAuthNext(rawNext) {
    const safe = sanitizeNextUrl(rawNext, 'generate.html');
    try {
      sessionStorage.setItem(POST_AUTH_NEXT_KEY, safe);
    } catch {
      // ignore
    }
    return safe;
  }

  function consumePostAuthNext(fallback = 'generate.html') {
    let stored = '';
    try {
      stored = sessionStorage.getItem(POST_AUTH_NEXT_KEY) || '';
      sessionStorage.removeItem(POST_AUTH_NEXT_KEY);
    } catch {
      // ignore
    }
    return sanitizeNextUrl(stored, fallback);
  }

  function getNextFromQuery(fallback = 'generate.html') {
    try {
      const params = new URLSearchParams(window.location.search);
      return sanitizeNextUrl(params.get('next') || '', fallback);
    } catch {
      return fallback;
    }
  }

  function revealProtectedContent() {
    const loader = document.getElementById('auth-gate-loader');
    const shell = document.getElementById('workspace-root');
    if (loader) loader.hidden = true;
    if (shell) shell.hidden = false;
  }

  /**
   * Enforces authenticated access on protected workspace pages.
   * Keeps workspace hidden until session is verified; redirects unauthenticated users
   * to `login.html?next=<current_safe_route>`.
   */
  async function requireAuth() {
    if (!window.LazyNotesAuth || typeof window.LazyNotesAuth.init !== 'function') {
      window.location.replace('login.html');
      return null;
    }

    const snapshot = await window.LazyNotesAuth.init();
    if (!snapshot || !snapshot.isAuthenticated) {
      const next = getCurrentRelativeRoute();
      window.location.replace(`auth.html?next=${encodeURIComponent(next)}#login`);
      return null;
    }

    // Silently ensure per-user server-managed encryption key is provisioned
    if (
      snapshot.user &&
      snapshot.user.id &&
      window.LazyNotesCrypto &&
      typeof window.LazyNotesCrypto.ensureKeyReady === 'function'
    ) {
      window.LazyNotesCrypto.ensureKeyReady(snapshot.user.id).catch(() => {});
    }

    revealProtectedContent();

    // Watch for session expiration or sign-out while on a protected page
    window.LazyNotesAuth.subscribe((nextSnap, eventName) => {
      if (eventName === 'SIGNED_OUT' || (nextSnap.initialized && !nextSnap.isAuthenticated)) {
        if (window.LazyNotesCrypto && typeof window.LazyNotesCrypto.resetCryptoState === 'function') {
          window.LazyNotesCrypto.resetCryptoState();
        }
        window.location.replace('auth.html#login');
      }
    });

    return snapshot;
  }

  /**
   * Used on guest-focused auth pages (`login.html`, `signup.html`).
   * Redirects already-authenticated users to their validated destination or `dashboard.html`.
   */
  async function redirectIfAuthenticated() {
    if (!window.LazyNotesAuth || typeof window.LazyNotesAuth.init !== 'function') {
      return null;
    }
    const snapshot = await window.LazyNotesAuth.init();
    if (snapshot && snapshot.isAuthenticated && !snapshot.recoveryMode) {
      const target = getNextFromQuery('generate.html');
      window.location.replace(target);
      return snapshot;
    }
    return snapshot;
  }

  /**
   * Fallback helper for `index.html` in case Supabase Redirect URLs fall back to root
   * with PKCE `?code=...` or recovery `#type=recovery` parameters.
   */
  function forwardAuthCallbackIfPresent() {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash || '';
      const hasRecovery =
        searchParams.get('type') === 'recovery' || /type=recovery/i.test(hash);

      if (hasRecovery) {
        window.location.replace(`reset-password.html${window.location.search}${hash}`);
        return true;
      }

      const hasOAuthCallback =
        searchParams.has('code') ||
        searchParams.has('error_description') ||
        /access_token=|error_description=/i.test(hash);

      if (hasOAuthCallback) {
        window.location.replace(`auth-callback.html${window.location.search}${hash}`);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  window.LazyNotesRouter = {
    sanitizeNextUrl,
    getCurrentRelativeRoute,
    storePostAuthNext,
    consumePostAuthNext,
    getNextFromQuery,
    requireAuth,
    redirectIfAuthenticated,
    forwardAuthCallbackIfPresent
  };
})();
