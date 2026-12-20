/**
 * Lazy Notes — Multi-Page Architecture, Routing & Security Regression Suite (Phase D)
 * Run with: node --test tests/multipage.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const PUBLIC_APP_PAGES = [
  'index.html',
  'auth.html',
  'login.html',
  'signup.html',
  'forgot-password.html',
  'reset-password.html',
  'auth-callback.html',
  '404.html'
];

const PROTECTED_PAGES = [
  'dashboard.html',
  'generate.html',
  'my-notes.html',
  'favourites.html',
  'settings.html'
];

const LEGAL_PAGES = ['privacy.html', 'terms.html', 'ai-disclaimer.html', 'cookies.html'];

test('1. All multi-page HTML files exist and obsolete single-page controllers are removed', () => {
  for (const page of [...PUBLIC_APP_PAGES, ...PROTECTED_PAGES, ...LEGAL_PAGES]) {
    assert.ok(fs.existsSync(page), `Missing expected HTML page: ${page}`);
  }
  for (const obsolete of ['js/script.js', 'js/dashboard.js', 'js/settings.js', 'js/auth-ui.js']) {
    assert.equal(fs.existsSync(obsolete), false, `Obsolete single-page controller still exists: ${obsolete}`);
  }
});

test('2. Every app/auth page enforces CSP, Referrer-Policy, and SHA-384 SRI on CDN scripts', () => {
  for (const page of [...PUBLIC_APP_PAGES, ...PROTECTED_PAGES]) {
    const html = fs.readFileSync(page, 'utf8');
    assert.match(html, /http-equiv="Content-Security-Policy"/i, `${page} missing CSP meta`);
    assert.match(
      html,
      /name="referrer"\s+content="strict-origin-when-cross-origin"/i,
      `${page} missing Referrer-Policy meta`
    );

    // Every external jsdelivr script tag must have sha384 SRI and crossorigin="anonymous"
    const cdnScripts = [...html.matchAll(/<script[^>]+src="https:\/\/cdn\.jsdelivr\.net[^"]+"[^>]*>/gi)];
    for (const [tag] of cdnScripts) {
      assert.match(tag, /integrity="sha384-[A-Za-z0-9+/=]+"/, `${page} CDN script missing SHA-384 SRI: ${tag}`);
      assert.match(tag, /crossorigin="anonymous"/, `${page} CDN script missing crossorigin: ${tag}`);
    }
  }
});

test('3. Landing page (index.html) is cleanly separated from authenticated workspace', () => {
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.equal(indexHtml.includes('id="note-generator-form"'), false, 'Landing page must not embed generator form');
  assert.equal(indexHtml.includes('id="settings-section"'), false, 'Landing page must not embed Account Settings');
  assert.equal(indexHtml.includes('id="dashboard-section"'), false, 'Landing page must not embed My Notes');
  assert.equal(indexHtml.includes('crypto-client.js'), false, 'Landing page must not load authenticated crypto-client');
  assert.ok(indexHtml.includes('id="guest-generator-form"'), 'Landing page must include guest 1-note trial form');
  assert.ok(indexHtml.includes('id="about"'), 'Landing page must include dedicated About section');
  assert.ok(indexHtml.includes('href="auth.html#login"'), 'Landing page must link to auth.html#login');
  assert.ok(indexHtml.includes('href="auth.html#signup"'), 'Landing page must link to auth.html#signup');

  const authHtml = fs.readFileSync('auth.html', 'utf8');
  assert.ok(authHtml.includes('id="auth-sliding-shell"'), 'auth.html must include horizontal sliding auth shell');
  assert.ok(authHtml.includes('id="auth-slide-overlay"'), 'auth.html must include sliding welcome overlay');
  assert.ok(authHtml.includes('data-toggle-password="login-password"'), 'auth.html must include password visibility toggle');
  assert.ok(authHtml.includes('id="signup-terms-checkbox"'), 'auth.html must include Terms acceptance checkbox');

  const genHtml = fs.readFileSync('generate.html', 'utf8');
  assert.ok(genHtml.includes('id="tri-body"'), 'generate.html must include 3-section workspace layout');
  assert.ok(genHtml.includes('id="paste-url-btn"'), 'generate.html must include Paste URL button');
  assert.ok(genHtml.includes('class="notes-split-layout"'), 'generate.html must include classic 2-column notebook split layout');
  assert.ok(genHtml.includes('data-notes-tab="timestamps"'), 'generate.html must include floating Notes Tab Bar');
  assert.ok(fs.existsSync('css/atomic-theme.css'), 'css/atomic-theme.css must exist');
  assert.ok(fs.existsSync('js/shared/parallax.js'), 'js/shared/parallax.js must exist');
});

test('4. All 5 protected pages include anti-FOUC auth gate, hidden workspace shell, and route guard', () => {
  for (const page of PROTECTED_PAGES) {
    const html = fs.readFileSync(page, 'utf8');
    assert.ok(html.includes('id="auth-gate-loader"'), `${page} missing #auth-gate-loader`);
    assert.match(html, /id="workspace-root"[^>]*\bhidden\b/, `${page} #workspace-root must start hidden`);
    assert.ok(html.includes('js/shared/router-guard.js'), `${page} must load router-guard.js`);
    assert.ok(html.includes('js/shared/workspace-shell.js'), `${page} must load workspace-shell.js`);
  }
});

test('5. router-guard.js sanitizeNextUrl prevents open redirects and allows safe internal routes', () => {
  const code = fs.readFileSync('js/shared/router-guard.js', 'utf8');
  const sandbox: Record<string, unknown> = {
    window: { location: { pathname: '/dashboard.html', search: '' } },
    document: { getElementById: () => null },
    sessionStorage: { getItem: () => '', setItem: () => {}, removeItem: () => {} },
    URLSearchParams
  };
  vm.runInNewContext(code, sandbox);
  const router = (sandbox.window as Record<string, unknown>).LazyNotesRouter as {
    sanitizeNextUrl: (raw: string, fallback?: string) => string;
  };

  // Safe internal workspace routes
  assert.equal(router.sanitizeNextUrl('dashboard.html'), 'dashboard.html');
  assert.equal(router.sanitizeNextUrl('my-notes.html'), 'my-notes.html');
  assert.equal(router.sanitizeNextUrl('/favourites.html'), 'favourites.html');
  assert.equal(
    router.sanitizeNextUrl('generate.html?noteId=11111111-2222-3333-4444-555555555555'),
    'generate.html?noteId=11111111-2222-3333-4444-555555555555'
  );

  // Open-redirect attacks must all fall back safely to generate.html
  assert.equal(router.sanitizeNextUrl('https://evil.com/phish'), 'generate.html');
  assert.equal(router.sanitizeNextUrl('//evil.com/phish'), 'generate.html');
  assert.equal(router.sanitizeNextUrl('javascript:alert(1)'), 'generate.html');
  assert.equal(router.sanitizeNextUrl('..\\evil.html'), 'generate.html');
  assert.equal(router.sanitizeNextUrl('generate.html?noteId=../../xss'), 'generate.html');
  assert.equal(router.sanitizeNextUrl('generate.html?noteId=not-a-uuid'), 'generate.html');
});

test('6. All page controllers enforce zero innerHTML and zero decrypted note web storage', () => {
  const pageScripts = [
    'js/pages/landing.js',
    'js/pages/auth-pages.js',
    'js/pages/dashboard-home.js',
    'js/pages/generate-page.js',
    'js/pages/notes-library.js',
    'js/pages/settings-page.js',
    'js/shared/right-dashboard.js'
  ];

  for (const script of pageScripts) {
    const code = fs.readFileSync(script, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    assert.equal(/innerHTML/i.test(code), false, `${script} must never use innerHTML`);
    assert.equal(/localStorage|sessionStorage|indexedDB/i.test(code), false, `${script} must not touch web storage`);
    assert.equal(/service_role|GEMINI_API_KEY|SUPADATA_API_KEY|LAZY_NOTES_KEK/i.test(code), false, `${script} leaked secret ref`);
  }
});

test('7. Every window.LazyNotes{Crypto,Backend,Auth,PDF}.<method> call across js/ matches an actual export', () => {
  const modules: Array<{ globalName: string; file: string }> = [
    { globalName: 'LazyNotesCrypto', file: 'js/crypto-client.js' },
    { globalName: 'LazyNotesBackend', file: 'js/supabase-client.js' },
    { globalName: 'LazyNotesAuth', file: 'js/auth.js' },
    { globalName: 'LazyNotesPDF', file: 'lazy-pdf/lazy-notes-pdf.js' }
  ];

  const callerFiles = [
    'js/auth.js',
    'js/crypto-client.js',
    'js/pages/landing.js',
    'js/pages/auth-pages.js',
    'js/pages/dashboard-home.js',
    'js/pages/generate-page.js',
    'js/pages/notes-library.js',
    'js/pages/settings-page.js',
    'js/shared/right-dashboard.js',
    'js/shared/router-guard.js',
    'js/shared/workspace-shell.js'
  ];

  for (const mod of modules) {
    const src = fs.readFileSync(mod.file, 'utf8');
    const blockRe = new RegExp(`window\\.${mod.globalName}\\s*=\\s*\\{([\\s\\S]*?)\\};`);
    const match = src.match(blockRe);
    assert.ok(match, `Could not locate window.${mod.globalName} export block in ${mod.file}`);

    const exportedMethods = new Set(
      [...match[1].matchAll(/(?:^|[,\n])\s*([a-zA-Z0-9_]+)\s*(?::|,|\n|$)/g)].map((m) => m[1])
    );

    const callRe = new RegExp(`window\\.${mod.globalName}\\.([a-zA-Z0-9_]+)`, 'g');
    for (const file of callerFiles) {
      const callerSrc = fs.readFileSync(file, 'utf8');
      const calls = [...callerSrc.matchAll(callRe)].map((m) => m[1]);
      for (const method of calls) {
        assert.ok(
          exportedMethods.has(method),
          `${file} calls window.${mod.globalName}.${method}, which is not exported by ${mod.file}`
        );
      }
    }
  }
});

test('8. Canonical timestamp utility maps displayed timestamps to exact YouTube playback seconds', () => {
  const src = fs.readFileSync('js/shared/timestamp-utils.js', 'utf8');
  const ctx: { window: Record<string, unknown>; URL: typeof URL; encodeURIComponent: typeof encodeURIComponent } = {
    window: {},
    URL,
    encodeURIComponent
  };
  vm.runInNewContext(src, ctx);
  const tsApi = ctx.window.LazyNotesTimestamps as {
    normalizeTimestampEntry: (
      ts: Record<string, unknown>,
      meta: Record<string, unknown>
    ) => { startSeconds: number; formattedTime: string; youtubeUrl: string };
  };

  const cases: Array<[string, number]> = [
    ['00:10', 10],
    ['01:16', 76],
    ['07:40', 460],
    ['11:01', 661],
    ['14:49', 889],
    ['20:26', 1226]
  ];

  // Test with shortened youtu.be URL containing extra si & conflicting t params
  const meta = {
    videoId: 'jDM6_TnYIqE',
    canonicalUrl: 'https://youtu.be/jDM6_TnYIqE?si=abc123&t=9999',
    durationSeconds: 1500
  };

  for (const [label, expectedSec] of cases) {
    // Even if a saved note had a mismatched youtubeUrl, canonical normalization repairs it
    const synced = tsApi.normalizeTimestampEntry(
      {
        startSeconds: expectedSec,
        formattedTime: label,
        youtubeUrl: 'https://www.youtube.com/watch?v=jDM6_TnYIqE&t=0s'
      },
      meta
    );
    assert.equal(synced.startSeconds, expectedSec);
    assert.equal(synced.formattedTime, label);
    assert.equal(synced.youtubeUrl, `https://www.youtube.com/watch?v=jDM6_TnYIqE&t=${expectedSec}s`);

    // Also verify parsing from formattedTime alone when startSeconds is absent
    const fromLabel = tsApi.normalizeTimestampEntry({ formattedTime: label }, meta);
    assert.equal(fromLabel.startSeconds, expectedSec);
    assert.equal(fromLabel.youtubeUrl, `https://www.youtube.com/watch?v=jDM6_TnYIqE&t=${expectedSec}s`);
  }

  // Clamp out-of-range timestamps to video duration
  const clamped = tsApi.normalizeTimestampEntry({ startSeconds: 2500 }, meta);
  assert.equal(clamped.startSeconds, 1500);
  assert.equal(clamped.formattedTime, '25:00');
  assert.equal(clamped.youtubeUrl, 'https://www.youtube.com/watch?v=jDM6_TnYIqE&t=1500s');
});
