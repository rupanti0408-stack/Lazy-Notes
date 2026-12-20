/**
 * Lazy Notes — Seamless Once-Per-Session Logo Intro Video Controller
 * Plays assets/videos/lazy-notes-intro.mp4 muted, without controls, once per
 * browser session. Automatically skips for reduced-motion users, playback
 * errors, or autoplay blocks.
 */
(() => {
  'use strict';

  const SESSION_KEY = 'ln_intro_video_played_v1';
  const MAX_DURATION_MS = 9000;

  const overlay = document.getElementById('ln-intro-overlay');
  const video = document.getElementById('ln-intro-video');
  const skipBtn = document.getElementById('ln-intro-skip');

  if (!overlay || !video) return;

  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let alreadyPlayed = false;
  try {
    alreadyPlayed = window.sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    alreadyPlayed = false;
  }

  if (prefersReduced || alreadyPlayed) {
    overlay.remove();
    return;
  }

  let finished = false;
  let safetyTimer = null;

  function revealLanding() {
    if (finished) return;
    finished = true;
    if (safetyTimer) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      /* ignore storage restrictions */
    }
    document.removeEventListener('keydown', onKeyDown);
    overlay.classList.add('is-leaving');
    window.setTimeout(() => {
      overlay.remove();
    }, 560);
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') revealLanding();
  }

  document.addEventListener('keydown', onKeyDown);
  if (skipBtn) skipBtn.addEventListener('click', revealLanding);

  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.controls = false;

  video.addEventListener('ended', revealLanding, { once: true });
  video.addEventListener('error', revealLanding, { once: true });

  // Ensure the page is always revealed even if video stalls or fails silently
  safetyTimer = window.setTimeout(revealLanding, MAX_DURATION_MS);

  const playPromise = video.play();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.catch(() => {
      // Autoplay blocked by browser policy — reveal landing page immediately
      revealLanding();
    });
  }
})();
