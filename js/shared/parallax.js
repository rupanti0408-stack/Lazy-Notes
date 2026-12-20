/**
 * Lazy Notes — Bidirectional Layered Parallax Scroll Engine
 *
 * Smoothly updates reveal progress (opacity, translateY, scale) and multi-layer
 * parallax offsets based on live scroll position — reversing naturally when scrolling up.
 * Respects `prefers-reduced-motion` and uses `requestAnimationFrame` with zero scroll hijacking.
 */

(() => {
  'use strict';

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function initParallax() {
    const reduceMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const revealEls = Array.from(document.querySelectorAll('[data-parallax-reveal]'));
    const layerEls = Array.from(document.querySelectorAll('[data-parallax-speed]'));

    if (reduceMotion) {
      revealEls.forEach((el) => {
        el.style.opacity = '1';
        el.style.transform = 'none';
      });
      return;
    }

    let rafId = null;

    function updateFrame() {
      rafId = null;
      const vh = window.innerHeight || 800;

      // Bidirectional scroll-linked reveal (reverses smoothly when scrolling back up)
      revealEls.forEach((el) => {
        const rect = el.getBoundingClientRect();
        // Progress: 0 when top enters bottom of viewport, 1 when top reaches 72% height
        const enterStart = vh * 0.98;
        const enterEnd = vh * 0.68;
        const progress = clamp((enterStart - rect.top) / (enterStart - enterEnd), 0, 1);

        const opacity = 0.12 + progress * 0.88;
        const translateY = (1 - progress) * 24;
        const scale = 0.96 + progress * 0.04;

        el.style.opacity = opacity.toFixed(3);
        el.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      });

      // Layered depth parallax
      layerEls.forEach((el) => {
        const speed = Number.parseFloat(el.getAttribute('data-parallax-speed') || '0');
        if (!Number.isFinite(speed) || speed === 0) return;
        const rect = el.getBoundingClientRect();
        const centerOffset = rect.top + rect.height / 2 - vh / 2;
        const shift = clamp(centerOffset * speed * -0.15, -42, 42);
        el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
      });
    }

    function onScrollOrResize() {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateFrame);
    }

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    updateFrame();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initParallax);
  } else {
    initParallax();
  }
})();
