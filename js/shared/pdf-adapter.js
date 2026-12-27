/**
 * Lazy Notes — Frontend PDF Data Adapter & On-Demand Export Lifecycle Guard
 *
 * Exposes `window.LazyNotesPDF` immediately without eagerly downloading the
 * ~2.52 MB local PDF/MathJax bundle (`jspdf.umd.min.js`, `tex-svg.js`,
 * `lazy-notes-pdf.js`). On first export click, delegates to `LazyNotesDeps.ensurePdfReady()`,
 * shows a subtle "Preparing PDF..." status toast, prevents duplicate concurrent exports,
 * adapts legacy/saved bundles, and supports cancellation on logout/account switch/unload.
 */
(() => {
  'use strict';

  if (window.__LN_PDF_ADAPTER_BOUND__) return;
  window.__LN_PDF_ADAPTER_BOUND__ = true;

  function toStringArray(value) {
    if (Array.isArray(value)) {
      return value
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (typeof item === 'number') return String(item);
          if (item && typeof item === 'object') {
            return String(item.text || item.formula || item.expression || item.content || '').trim();
          }
          return '';
        })
        .filter(Boolean);
    }
    if (typeof value === 'string' && value.trim()) {
      return [value.trim()];
    }
    return [];
  }

  function pickText(...candidates) {
    for (const val of candidates) {
      if (typeof val === 'string' && val.trim()) return val.trim();
      if (typeof val === 'number') return String(val);
    }
    return '';
  }

  function normalizeFormulaList(value) {
    if (Array.isArray(value)) {
      return value
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (typeof item === 'number') return String(item);
          if (item && typeof item === 'object') {
            const equation = pickText(item.equation, item.formula, item.expression, item.latex, item.text, item.content);
            if (!equation) return '';
            const title = pickText(item.title, item.name, item.label);
            const condition = pickText(item.condition, item.note, item.when);
            const description = pickText(item.description, item.meaning);
            const rawVars = Array.isArray(item.variables) ? item.variables : [];
            const variables = rawVars
              .map((v) => {
                if (!v || typeof v !== 'object') return null;
                const symbol = pickText(v.symbol, v.var, v.name);
                const meaning = pickText(v.meaning, v.description, v.def);
                const unit = pickText(v.unit, v.siUnit, v.units);
                if (!symbol && !meaning) return null;
                return { symbol, meaning, unit };
              })
              .filter(Boolean);
            if (title || variables.length || condition || description) {
              return { title, equation, variables, condition, description };
            }
            return equation;
          }
          return '';
        })
        .filter((entry) => (typeof entry === 'string' ? Boolean(entry) : Boolean(entry && entry.equation)));
    }
    if (typeof value === 'string' && value.trim()) {
      return [value.trim()];
    }
    return [];
  }

  function normalizeTopic(raw) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      const cleaned = raw.trim();
      return cleaned || null;
    }
    if (typeof raw !== 'object') return null;

    const heading = pickText(raw.heading, raw.title, raw.name, raw.topic);
    const summary = pickText(raw.summary, raw.description, raw.content, raw.explanation);
    const bullets = toStringArray(raw.bullets || raw.points || raw.details || raw.subpoints);
    const formulas = normalizeFormulaList(raw.formulas || raw.equations);
    const examples = toStringArray(raw.examples);
    const callout = pickText(raw.callout, raw.keyPoint, raw.important, raw.note);

    if (!heading && !summary && !bullets.length && !formulas.length && !examples.length && !callout) {
      return null;
    }

    return { heading, summary, bullets, formulas, examples, callout };
  }

  function adaptBundleForPdf(rawBundle) {
    const src = rawBundle && typeof rawBundle === 'object' ? rawBundle : {};
    const srcMeta = src.meta && typeof src.meta === 'object' ? src.meta : {};
    const srcNotes = src.notes && typeof src.notes === 'object' ? src.notes : {};

    const title = pickText(srcMeta.title, src.title, srcNotes.title, 'Study Notes');

    const rawTopics = Array.isArray(srcNotes.topics)
      ? srcNotes.topics
      : Array.isArray(srcNotes.sections)
        ? srcNotes.sections
        : [];
    const topics = rawTopics.map(normalizeTopic).filter(Boolean);

    const keyTakeaways = toStringArray(
      srcNotes.keyTakeaways || srcNotes.takeaways || srcNotes.highlights
    );

    if (!topics.length && !keyTakeaways.length) {
      const fallbackParts = [pickText(srcNotes.overview), pickText(srcNotes.summary)].filter(Boolean);
      if (fallbackParts.length) {
        topics.push({
          heading: title || 'Study Summary',
          summary: fallbackParts.join('\n\n'),
          bullets: [],
          formulas: [],
          examples: [],
          callout: ''
        });
      }
    }

    return {
      meta: { ...srcMeta, title },
      notes: { ...srcNotes, topics, keyTakeaways }
    };
  }

  function showToast(msg, variant = 'info') {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg, variant);
    }
  }

  let isPreparing = false;
  let cancelGeneration = 0;

  // Capture raw synchronous export if lazy-notes-pdf.js was already loaded eagerly
  const preloadedApi = window.LazyNotesPDF;
  let rawExportFn =
    preloadedApi && typeof preloadedApi.downloadStudyNotesPDF === 'function'
      ? preloadedApi.__lnRawDownload || preloadedApi.downloadStudyNotesPDF
      : null;
  let realCancelFn =
    preloadedApi && typeof preloadedApi.cancelExport === 'function'
      ? preloadedApi.cancelExport.bind(preloadedApi)
      : null;

  function cancelActiveExport() {
    cancelGeneration += 1;
    isPreparing = false;
    if (realCancelFn) {
      realCancelFn();
    } else if (
      window.LazyNotesPDF &&
      typeof window.LazyNotesPDF.__lnRawCancel === 'function'
    ) {
      window.LazyNotesPDF.__lnRawCancel();
    }
  }

  async function downloadStudyNotesPDF(bundle) {
    if (isPreparing) return;
    const adapted = adaptBundleForPdf(bundle);

    if (rawExportFn) {
      return rawExportFn(adapted);
    }

    if (!window.LazyNotesDeps || typeof window.LazyNotesDeps.ensurePdfReady !== 'function') {
      showToast('PDF exporter is unavailable right now. Please refresh and try again.');
      return;
    }

    isPreparing = true;
    const myGen = cancelGeneration;
    showToast('Preparing PDF...', 'info');

    try {
      const realApi = await window.LazyNotesDeps.ensurePdfReady();
      if (myGen !== cancelGeneration) return;

      if (realApi && typeof realApi.__lnRawDownload === 'function') {
        rawExportFn = realApi.__lnRawDownload;
      } else if (realApi && typeof realApi.downloadStudyNotesPDF === 'function' && realApi.downloadStudyNotesPDF !== downloadStudyNotesPDF) {
        rawExportFn = realApi.downloadStudyNotesPDF;
      }
      if (realApi && typeof realApi.cancelExport === 'function' && realApi.cancelExport !== cancelActiveExport) {
        realCancelFn = realApi.cancelExport.bind(realApi);
      }

      // Re-install adapter wrapper on top of freshly loaded global API
      window.LazyNotesPDF = Object.assign({}, realApi || {}, publicApi);

      if (typeof rawExportFn !== 'function') {
        throw new Error('PDF generator failed to initialize.');
      }
      return rawExportFn(adapted);
    } catch (err) {
      if (myGen === cancelGeneration) {
        showToast((err && err.message) || 'Could not load PDF generator. Please try again.');
      }
    } finally {
      if (myGen === cancelGeneration) {
        isPreparing = false;
      }
    }
  }

  const publicApi = {
    downloadStudyNotesPDF,
    cancelExport: cancelActiveExport,
    adaptBundleForPdf
  };

  window.LazyNotesPDF = Object.assign({}, preloadedApi || {}, publicApi);

  let authSubscribed = false;
  let lastUserId = null;

  function bindAuthExportGuard() {
    if (authSubscribed) return;
    if (!window.LazyNotesAuth || typeof window.LazyNotesAuth.subscribe !== 'function') return;
    authSubscribed = true;

    const initial =
      typeof window.LazyNotesAuth.getSnapshot === 'function'
        ? window.LazyNotesAuth.getSnapshot()
        : null;
    lastUserId = initial && initial.user ? initial.user.id || null : null;

    window.LazyNotesAuth.subscribe((snapshot) => {
      const nextUserId =
        snapshot && snapshot.isAuthenticated && snapshot.user ? snapshot.user.id || null : null;

      if (!snapshot || !snapshot.isAuthenticated) {
        if (lastUserId !== null) cancelActiveExport();
        lastUserId = null;
        return;
      }
      if (lastUserId !== null && nextUserId !== lastUserId) {
        cancelActiveExport();
      }
      lastUserId = nextUserId;
    });
  }

  window.addEventListener('pagehide', cancelActiveExport);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindAuthExportGuard, { once: true });
  } else {
    bindAuthExportGuard();
  }
})();
