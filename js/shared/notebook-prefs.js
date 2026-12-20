/**
 * Lazy Notes — Reading Preferences ("Aa") Manager
 *
 * Stores ONLY non-sensitive display preferences (fontSize, lineSpacing, readingWidth, layout)
 * in localStorage under a dedicated UI key. Never stores note content or user data.
 * Delegates Light/Dark/System theme changes to the existing `window.LazyNotesTheme` API.
 */

(() => {
  'use strict';

  const PREFS_KEY = 'lazy-notes-reading-prefs-v1';

  const DEFAULTS = {
    fontSize: 'md',       // sm | md | lg | xl
    lineSpacing: 'normal', // compact | normal | relaxed
    readingWidth: 'standard', // narrow | standard | wide
    layout: 'continuous'  // continuous | tabs
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return { ...DEFAULTS };
      const parsed = JSON.parse(raw);
      return {
        fontSize: ['sm', 'md', 'lg', 'xl'].includes(parsed.fontSize) ? parsed.fontSize : DEFAULTS.fontSize,
        lineSpacing: ['compact', 'normal', 'relaxed'].includes(parsed.lineSpacing) ? parsed.lineSpacing : DEFAULTS.lineSpacing,
        readingWidth: ['narrow', 'standard', 'wide'].includes(parsed.readingWidth) ? parsed.readingWidth : DEFAULTS.readingWidth,
        layout: ['continuous', 'tabs'].includes(parsed.layout) ? parsed.layout : DEFAULTS.layout
      };
    } catch {
      return { ...DEFAULTS };
    }
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }

  function applyPrefsToSurface(surfaceEl, prefs) {
    if (!surfaceEl || !prefs) return;
    surfaceEl.setAttribute('data-font-size', prefs.fontSize);
    surfaceEl.setAttribute('data-line-spacing', prefs.lineSpacing);
    surfaceEl.setAttribute('data-reading-width', prefs.readingWidth);
    surfaceEl.setAttribute('data-reading-layout', prefs.layout);
  }

  function resetPrefs() {
    const fresh = { ...DEFAULTS };
    savePrefs(fresh);
    return fresh;
  }

  window.LazyNotesReadingPrefs = {
    DEFAULTS,
    load: loadPrefs,
    save: savePrefs,
    apply: applyPrefsToSurface,
    reset: resetPrefs
  };
})();
