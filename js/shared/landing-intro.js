/**
 * Lazy Notes — Non-Blocking Once-Per-Session Branded Entrance (<= 1.35s)
 * Stores only a non-sensitive boolean UI flag in sessionStorage so the entrance
 * plays once per browser session and skips automatically for reduced-motion users.
 */
(() => {
  'use strict';

  const KEY = 'lazyNotesStoryIntroSeen';

  function runIntro() {
    const overlay = document.getElementById('story-intro');
    if (!overlay) return;

    const reducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(KEY) === '1';
    } catch {
      alreadySeen = false;
    }

    if (reducedMotion || alreadySeen) {
      overlay.hidden = true;
      overlay.classList.add('is-done');
      return;
    }

    try {
      window.sessionStorage.setItem(KEY, '1');
    } catch {
      // Ignore restricted storage contexts
    }

    overlay.hidden = false;
    window.setTimeout(() => {
      overlay.classList.add('is-done');
      window.setTimeout(() => {
        overlay.hidden = true;
      }, 440);
    }, 1050);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runIntro);
  } else {
    runIntro();
  }
})();
