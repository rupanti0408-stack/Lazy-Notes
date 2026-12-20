/**
 * Lazy Notes — Reusable Animated Password Visibility Toggle
 * Zero innerHTML, zero web storage, CSP-safe external script.
 * Upgrades every `[data-toggle-password]` and `[data-sec-toggle-pass]` button
 * with a crisp animated SVG eye while preserving existing auth logic, cursor
 * position, and input focus.
 */
(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createSvgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function buildAnimatedEyeSvg() {
    const svg = createSvgEl('svg', {
      viewBox: '0 0 24 24',
      width: 21,
      height: 21,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      class: 'ln-eye-svg',
      'aria-hidden': 'true'
    });

    // Lower curved lid (serves as the graceful closed eyelid when hidden)
    const lowerLid = createSvgEl('path', {
      d: 'M2.8 12C5.2 16 8.3 17.8 12 17.8S18.8 16 21.2 12',
      class: 'ln-eye-lid-lower'
    });

    // Upper curved lid (opens smoothly when password is revealed)
    const upperLid = createSvgEl('path', {
      d: 'M2.8 12C5.2 8 8.3 6.2 12 6.2S18.8 8 21.2 12',
      class: 'ln-eye-lid-upper'
    });

    // Crisp pupil (scales in when open, glances subtly on hover)
    const pupil = createSvgEl('circle', {
      cx: 12,
      cy: 12,
      r: 2.6,
      fill: 'currentColor',
      stroke: 'none',
      class: 'ln-eye-pupil'
    });

    // Subtle eyelashes (visible only when eyelid is closed)
    const lashes = createSvgEl('g', { class: 'ln-eye-lashes' });
    lashes.appendChild(createSvgEl('line', { x1: 7.4, y1: 16.4, x2: 6.2, y2: 18.7 }));
    lashes.appendChild(createSvgEl('line', { x1: 12, y1: 17.8, x2: 12, y2: 20.2 }));
    lashes.appendChild(createSvgEl('line', { x1: 16.6, y1: 16.4, x2: 17.8, y2: 18.7 }));

    svg.append(upperLid, lowerLid, pupil, lashes);
    return svg;
  }

  function enhancePasswordToggle(btn) {
    if (!btn || btn.dataset.lnEyeEnhanced === '1') return;
    btn.dataset.lnEyeEnhanced = '1';
    btn.type = 'button';
    btn.replaceChildren(buildAnimatedEyeSvg());

    const targetId =
      btn.getAttribute('data-toggle-password') || btn.getAttribute('data-sec-toggle-pass');
    const input = targetId ? document.getElementById(targetId) : null;
    if (!input) return;

    // Sync initial aria attributes with input's actual state
    const isVisible = input.type === 'text';
    btn.setAttribute('aria-pressed', String(isVisible));
    btn.setAttribute('aria-label', isVisible ? 'Hide password' : 'Show password');
    btn.setAttribute('title', isVisible ? 'Hide password' : 'Show password');

    // Keep input focused & preserve caret position when clicking the eye button
    let savedStart = null;
    let savedEnd = null;
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (document.activeElement === input) {
        savedStart = input.selectionStart;
        savedEnd = input.selectionEnd;
      } else {
        savedStart = null;
        savedEnd = null;
      }
    });

    // Defer sync slightly so existing click handler toggles input.type first
    btn.addEventListener('click', () => {
      window.queueMicrotask(() => {
        const nowVisible = input.type === 'text';
        btn.setAttribute('aria-pressed', String(nowVisible));
        btn.setAttribute('aria-label', nowVisible ? 'Hide password' : 'Show password');
        btn.setAttribute('title', nowVisible ? 'Hide password' : 'Show password');
        if (savedStart !== null && typeof input.setSelectionRange === 'function') {
          try {
            input.setSelectionRange(savedStart, savedEnd);
          } catch {
            /* ignore unsupported input types */
          }
          savedStart = null;
          savedEnd = null;
        }
      });
    });
  }

  function initPasswordToggles() {
    document
      .querySelectorAll('[data-toggle-password], [data-sec-toggle-pass]')
      .forEach(enhancePasswordToggle);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPasswordToggles);
  } else {
    initPasswordToggles();
  }
})();
