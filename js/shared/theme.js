/**
 * Lazy Notes — Liquid Mercury Theme Toggle & Sunrise/Sunset Theme Manager
 *
 * Persists only the non-sensitive UI appearance preference in `localStorage`
 * under `lazy-notes-theme`. Upgrades every `#theme-toggle` button into an
 * accessible, strictly monochromatic liquid-mercury switch using safe DOM/SVG APIs
 * (zero `innerHTML`) with full `prefers-reduced-motion` support.
 */

(() => {
  'use strict';

  const STORAGE_KEY = 'lazy-notes-theme';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const html = document.documentElement;
  let mediaListenerBound = false;

  function resolveEffectiveTheme(pref) {
    if (pref === 'dark' || pref === 'light') return pref;
    const prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    return prefersDark ? 'dark' : 'light';
  }

  function ensureMercuryGooFilter() {
    if (!document.body || document.getElementById('ln-mercury-svg-defs')) return;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'ln-mercury-svg-defs';
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.style.width = '0';
    svg.style.height = '0';
    svg.style.pointerEvents = 'none';

    const defs = document.createElementNS(SVG_NS, 'defs');
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.id = 'mercury-goo';

    const blur = document.createElementNS(SVG_NS, 'feGaussianBlur');
    blur.setAttribute('in', 'SourceGraphic');
    blur.setAttribute('stdDeviation', '5.5');
    blur.setAttribute('result', 'blur');

    const matrix = document.createElementNS(SVG_NS, 'feColorMatrix');
    matrix.setAttribute('in', 'blur');
    matrix.setAttribute('mode', 'matrix');
    matrix.setAttribute('values', '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9');
    matrix.setAttribute('result', 'goo');

    const composite = document.createElementNS(SVG_NS, 'feComposite');
    composite.setAttribute('in', 'SourceGraphic');
    composite.setAttribute('in2', 'goo');
    composite.setAttribute('operator', 'atop');

    filter.append(blur, matrix, composite);
    defs.appendChild(filter);
    svg.appendChild(defs);
    document.body.appendChild(svg);
  }

  function createSunSvg() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '4');

    const rays = document.createElementNS(SVG_NS, 'path');
    rays.setAttribute(
      'd',
      'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41'
    );
    svg.append(circle, rays);
    return svg;
  }

  function createMoonSvg() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z');
    svg.appendChild(path);
    return svg;
  }

  function upgradeButtonToMercury(btn) {
    if (btn.dataset.lnMercuryUpgraded === 'true') return;
    btn.dataset.lnMercuryUpgraded = 'true';

    btn.classList.remove('icon-btn', 'topbar-icon-btn');
    btn.classList.add('mercury-toggle');
    btn.setAttribute('role', 'switch');
    btn.setAttribute('title', 'Switch Light / Dark Mode');

    const track = document.createElement('span');
    track.className = 'mercury-toggle-track';
    track.setAttribute('aria-hidden', 'true');

    const sunSlot = document.createElement('span');
    sunSlot.className = 'mercury-icon mercury-icon-sun';
    sunSlot.appendChild(createSunSvg());

    const moonSlot = document.createElement('span');
    moonSlot.className = 'mercury-icon mercury-icon-moon';
    moonSlot.appendChild(createMoonSvg());

    const fluidLayer = document.createElement('span');
    fluidLayer.className = 'mercury-fluid-layer';

    const trail = document.createElement('span');
    trail.className = 'mercury-trail';

    const bridge = document.createElement('span');
    bridge.className = 'mercury-bridge';

    const droplet = document.createElement('span');
    droplet.className = 'mercury-droplet';

    const specular = document.createElement('span');
    specular.className = 'mercury-specular';
    droplet.appendChild(specular);

    fluidLayer.append(bridge, trail, droplet);
    track.append(sunSlot, moonSlot, fluidLayer);
    btn.replaceChildren(track);
  }

  function updateToggleButtons(effectiveTheme, flowDirection = null) {
    const isDark = effectiveTheme === 'dark';
    const label = isDark ? 'Switch to light silver mode' : 'Switch to dark atomic mode';

    document.querySelectorAll('#theme-toggle, [data-theme-toggle]').forEach((btn) => {
      upgradeButtonToMercury(btn);
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-checked', String(isDark));
      btn.classList.toggle('is-dark', isDark);

      if (flowDirection) {
        btn.classList.remove('is-flowing-to-dark', 'is-flowing-to-light');
        // Force reflow so repeat clicks replay the mercury stretch cleanly
        void btn.offsetWidth;
        btn.classList.add(
          flowDirection === 'dark' ? 'is-flowing-to-dark' : 'is-flowing-to-light'
        );
        window.clearTimeout(btn._lnFlowTimer);
        btn._lnFlowTimer = window.setTimeout(() => {
          btn.classList.remove('is-flowing-to-dark', 'is-flowing-to-light');
        }, 880);
      }
    });
  }

  let dipSwitchTimer = null;
  let dipCleanupTimer = null;

  function playDipTransition(targetEffectiveTheme, onMidpointSwap) {
    const reduceMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || !document.body) {
      onMidpointSwap();
      return;
    }

    if (dipSwitchTimer !== null) {
      window.clearTimeout(dipSwitchTimer);
      dipSwitchTimer = null;
    }
    if (dipCleanupTimer !== null) {
      window.clearTimeout(dipCleanupTimer);
      dipCleanupTimer = null;
    }

    const existing = document.getElementById('ln-theme-dip-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'ln-theme-dip-overlay';
    overlay.className =
      'ln-theme-dip-overlay ' + (targetEffectiveTheme === 'dark' ? 'to-dark' : 'to-light');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.appendChild(overlay);

    // Swap theme cleanly at full solid coverage (~220ms), then fade back to view
    dipSwitchTimer = window.setTimeout(() => {
      dipSwitchTimer = null;
      onMidpointSwap();
    }, 220);

    dipCleanupTimer = window.setTimeout(() => {
      dipCleanupTimer = null;
      overlay.remove();
    }, 510);
  }

  function applyThemePreference(pref, options = {}) {
    const valid = pref === 'dark' || pref === 'light' || pref === 'system' ? pref : 'system';
    const prevEffective = html.getAttribute('data-theme');
    const effective = resolveEffectiveTheme(valid);
    const changed = Boolean(options.animate && prevEffective && prevEffective !== effective);

    const commitTheme = () => {
      html.setAttribute('data-theme', effective);
      updateToggleButtons(effective, changed ? effective : null);
    };

    if (changed) {
      updateToggleButtons(effective, effective);
      playDipTransition(effective, commitTheme);
    } else {
      commitTheme();
    }

    if (options.persist !== false) {
      try {
        localStorage.setItem(STORAGE_KEY, valid);
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
    }
    return effective;
  }

  function getSavedPreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  }

  function toggleTheme() {
    const current = html.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    return applyThemePreference(current === 'dark' ? 'light' : 'dark', {
      persist: true,
      animate: true
    });
  }

  function bindToggleButtons() {
    ensureMercuryGooFilter();
    document.querySelectorAll('#theme-toggle, [data-theme-toggle]').forEach((btn) => {
      upgradeButtonToMercury(btn);
      if (btn.dataset.lnThemeBound === 'true') return;
      btn.dataset.lnThemeBound = 'true';
      btn.addEventListener('click', toggleTheme);
    });
    updateToggleButtons(html.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  }

  function init() {
    ensureMercuryGooFilter();
    applyThemePreference(getSavedPreference(), { persist: false, animate: false });
    bindToggleButtons();

    if (!mediaListenerBound && window.matchMedia) {
      mediaListenerBound = true;
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => {
        if (getSavedPreference() === 'system') {
          applyThemePreference('system', { persist: false, animate: false });
        }
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange);
      }
    }
  }

  applyThemePreference(getSavedPreference(), { persist: false, animate: false });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.LazyNotesApplyThemePreference = applyThemePreference;
  window.LazyNotesTheme = {
    init,
    applyThemePreference,
    getSavedPreference,
    toggleTheme,
    bindToggleButtons
  };
})();
