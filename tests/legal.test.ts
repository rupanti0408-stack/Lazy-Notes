/**
 * Lazy Notes — Legal, Privacy & Transparency Verification Test Suite
 *
 * Run locally with Node.js:
 *   node --test tests/legal.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const LEGAL_PAGES = [
  'privacy.html',
  'terms.html',
  'ai-disclaimer.html',
  'cookies.html'
];

test('1. All 4 public legal pages exist, are unauthenticated, theme-aware, and contain zero trackers', () => {
  assert.equal(fs.existsSync('copyright.html'), false, 'Dedicated copyright.html should be removed');
  for (const page of LEGAL_PAGES) {
    assert.ok(fs.existsSync(page), `Missing legal page: ${page}`);
    const html = fs.readFileSync(page, 'utf8');
    assert.ok(html.includes('css/style.css'), `${page} must share main design system CSS`);
    assert.ok(html.includes('js/legal-theme.js'), `${page} must support light/dark theme sync`);
    assert.ok(html.includes('href="index.html"'), `${page} must link back to app`);
    assert.equal(html.includes('copyright.html'), false, `${page} must not link to removed copyright.html`);
    assert.equal(html.includes('COPYRIGHT_EMAIL'), false, `${page} must not include unused COPYRIGHT_EMAIL placeholder`);
    // Must remain publicly accessible without requiring Supabase Auth SDK or analytics trackers
    assert.equal(html.includes('supabase-js'), false, `${page} must not require auth SDK`);
    assert.equal(/googletagmanager|google-analytics|facebook\.net|hotjar|mixpanel/i.test(html), false);
  }
});

test('2. Legal content accuracy: honest server-managed encryption & Terms copyright ownership disclaimer', () => {
  const privacy = fs.readFileSync('privacy.html', 'utf8');
  assert.ok(/AES-256-GCM/i.test(privacy));
  assert.ok(/not zero-knowledge end-to-end encryption/i.test(privacy));
  assert.ok(/Supadata/i.test(privacy) && /Gemini/i.test(privacy) && /Supabase/i.test(privacy));

  const terms = fs.readFileSync('terms.html', 'utf8');
  assert.ok(/non-commercial educational and portfolio project/i.test(terms));
  assert.ok(/Copyright, Content Ownership/i.test(terms));
  assert.ok(/does not automatically authorize/i.test(terms));
  assert.equal(/Takedown/i.test(terms), false);

  const aiDisclaimer = fs.readFileSync('ai-disclaimer.html', 'utf8');
  assert.ok(/inaccuracies/i.test(aiDisclaimer));
  assert.ok(/verify/i.test(aiDisclaimer));

  const cookies = fs.readFileSync('cookies.html', 'utf8');
  assert.ok(/lazy-notes-theme/i.test(cookies));
  assert.ok(/do not use advertising cookies/i.test(cookies));
});

test('3. Main app integrates legal links in Footer, Account Settings & Sign Up Terms acceptance', () => {
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  const settingsHtml = fs.readFileSync('settings.html', 'utf8');
  const signupHtml = fs.readFileSync('signup.html', 'utf8');
  assert.equal(indexHtml.includes('copyright.html'), false, 'index.html must not link to removed copyright.html');
  assert.equal(settingsHtml.includes('copyright.html'), false, 'settings.html must not link to removed copyright.html');
  for (const page of LEGAL_PAGES) {
    assert.ok(indexHtml.includes(`href="${page}"`), `Expected ${page} linked in index.html footer`);
    assert.ok(settingsHtml.includes(`href="${page}"`), `Expected ${page} linked in settings.html`);
  }
  assert.ok(signupHtml.includes('id="signup-terms-checkbox"'), 'signup.html must include Terms checkbox');

  const authPagesJs = fs.readFileSync('js/pages/auth-pages.js', 'utf8');
  assert.ok(authPagesJs.includes('signup-terms-checkbox'), 'auth-pages.js must enforce Terms checkbox');
  assert.ok(fs.existsSync('supabase/migrations/202612060003_legal_acceptances.sql'));
});
