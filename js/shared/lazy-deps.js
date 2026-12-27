/**
 * Lazy Notes — Shared On-Demand Local Dependency Loader
 *
 * Defers heavy local libraries (`tex-svg.js` ~2.06 MB, `jspdf.umd.min.js` ~410 KB,
 * `lazy-notes-pdf.js` ~45 KB) until actually needed, keeping initial page load fast
 * while maintaining zero external CDN dependencies and strict initialization order.
 *
 * Guarantees:
 * - Single shared Promise per asset/bundle (prevents duplicate concurrent downloads).
 * - Reuses already-loaded globals (never duplicates MathJax or jsPDF instances).
 * - Clears rejected Promises so subsequent retries recover cleanly.
 * - Zero `innerHTML`, zero persistent web storage.
 */
(() => {
  'use strict';

  if (window.LazyNotesDeps) return;

  const scriptPromises = new Map();
  let mathJaxPromise = null;
  let pdfBundlePromise = null;

  function loadScriptOnce(src) {
    const key = String(src || '').trim();
    if (!key) return Promise.reject(new Error('Invalid script URL.'));
    if (scriptPromises.has(key)) return scriptPromises.get(key);

    const existing = document.querySelector(`script[data-ln-lazy-src="${key}"]`);
    if (existing && existing.dataset.lnLoaded === 'true') {
      const done = Promise.resolve();
      scriptPromises.set(key, done);
      return done;
    }

    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = key;
      script.async = true;
      script.dataset.lnLazySrc = key;

      script.addEventListener('load', () => {
        script.dataset.lnLoaded = 'true';
        resolve();
      });

      script.addEventListener('error', () => {
        scriptPromises.delete(key);
        script.remove();
        reject(new Error(`Failed to load local dependency: ${key}`));
      });

      (document.head || document.documentElement).appendChild(script);
    });

    scriptPromises.set(key, promise);
    return promise;
  }

  /**
   * Loads local MathJax (`math-config.js` -> `tex-svg.js`) and awaits startup.
   * Does NOT load jsPDF or `lazy-notes-pdf.js`.
   */
  function ensureMathJaxReady() {
    if (window.MathJax && typeof window.MathJax.tex2svg === 'function') {
      const ready =
        window.MathJax.startup && window.MathJax.startup.promise
          ? window.MathJax.startup.promise
          : Promise.resolve();
      return ready.then(() => window.MathJax);
    }

    if (mathJaxPromise) return mathJaxPromise;

    mathJaxPromise = (async () => {
      await loadScriptOnce('lazy-pdf/math-config.js');
      await loadScriptOnce('lazy-pdf/tex-svg.js');
      if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
        await window.MathJax.startup.promise;
      }
      return window.MathJax;
    })().catch((err) => {
      mathJaxPromise = null;
      throw err;
    });

    return mathJaxPromise;
  }

  /**
   * Loads all local PDF dependencies in exact required order:
   *   1. lazy-pdf/jspdf.umd.min.js
   *   2. lazy-pdf/math-config.js -> lazy-pdf/tex-svg.js (via ensureMathJaxReady)
   *   3. lazy-pdf/lazy-notes-pdf.js?v=4
   */
  function ensurePdfReady() {
    if (
      window.jspdf &&
      window.MathJax &&
      typeof window.MathJax.tex2svg === 'function' &&
      window.LazyNotesPDF &&
      typeof window.LazyNotesPDF.__lnRawDownload === 'function'
    ) {
      return Promise.resolve(window.LazyNotesPDF);
    }

    if (pdfBundlePromise) return pdfBundlePromise;

    pdfBundlePromise = (async () => {
      await loadScriptOnce('lazy-pdf/jspdf.umd.min.js');
      await ensureMathJaxReady();
      await loadScriptOnce('lazy-pdf/lazy-notes-pdf.js?v=4');

      const realApi = window.LazyNotesPDF;
      if (realApi && typeof realApi.downloadStudyNotesPDF === 'function' && !realApi.__lnRawDownload) {
        realApi.__lnRawDownload = realApi.downloadStudyNotesPDF;
      }
      return realApi;
    })().catch((err) => {
      pdfBundlePromise = null;
      throw err;
    });

    return pdfBundlePromise;
  }

  window.LazyNotesDeps = {
    loadScriptOnce,
    ensureMathJaxReady,
    ensurePdfReady
  };
})();
