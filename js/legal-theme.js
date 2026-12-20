/**
 * Lazy Notes — Lightweight Theme Sync for Public Legal Pages
 * Reads the shared `lazy-notes-theme` preference ('light' | 'dark' | 'system')
 * with zero tracking, zero analytics, and zero authentication requirements.
 */

(() => {
  'use strict';

  const html = document.documentElement;
  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  function resolve(pref) {
    if (pref === 'system') return media && media.matches ? 'dark' : 'light';
    return pref === 'dark' ? 'dark' : 'light';
  }

  function apply(pref) {
    const normalized = pref === 'dark' || pref === 'system' ? pref : 'light';
    const resolved = resolve(normalized);
    html.setAttribute('data-theme', resolved);
    try {
      localStorage.setItem('lazy-notes-theme', normalized);
    } catch {
      // ignore storage restrictions
    }
    const btn = document.getElementById('legal-theme-toggle');
    if (btn) {
      btn.setAttribute(
        'aria-label',
        resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
      );
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    let saved = 'light';
    try {
      saved = localStorage.getItem('lazy-notes-theme') || 'light';
    } catch {
      saved = 'light';
    }
    apply(saved);

    const toggle = document.getElementById('legal-theme-toggle');
    if (toggle) {
      toggle.addEventListener('click', () => {
        const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        apply(next);
      });
    }

    const yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  });
})();
