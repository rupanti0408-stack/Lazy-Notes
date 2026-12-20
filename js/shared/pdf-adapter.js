/**
 * Lazy Notes — Frontend PDF Data Adapter & Export Lifecycle Guard
 *
 * Bridges newly generated notes and legacy/saved decrypted notes to the
 * local `lazy-pdf/lazy-notes-pdf.js` exporter without altering backend
 * schemas, auth, or encryption. Automatically cancels pending PDF exports
 * on logout, account switching, or page unload.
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
    const formulas = toStringArray(raw.formulas || raw.equations);
    const examples = toStringArray(raw.examples);
    const callout = pickText(raw.callout, raw.keyPoint, raw.important, raw.note);

    if (!heading && !summary && !bullets.length && !formulas.length && !examples.length && !callout) {
      return null;
    }

    return {
      heading,
      summary,
      bullets,
      formulas,
      examples,
      callout
    };
  }

  /**
   * Adapts newly generated or previously saved note bundles into the exact
   * shape expected by `lazy-pdf/lazy-notes-pdf.js`.
   */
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

    // Legacy saved notes edited with only overview/summary still export cleanly
    if (!topics.length && !keyTakeaways.length) {
      const fallbackParts = [
        pickText(srcNotes.overview),
        pickText(srcNotes.summary)
      ].filter(Boolean);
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
      meta: {
        ...srcMeta,
        title
      },
      notes: {
        ...srcNotes,
        topics,
        keyTakeaways
      }
    };
  }

  const pdfApi = window.LazyNotesPDF;
  if (pdfApi && typeof pdfApi.downloadStudyNotesPDF === 'function') {
    const rawDownload = pdfApi.downloadStudyNotesPDF;
    pdfApi.downloadStudyNotesPDF = function adaptedDownloadStudyNotesPDF(bundle) {
      const adapted = adaptBundleForPdf(bundle);
      return rawDownload(adapted);
    };
    pdfApi.adaptBundleForPdf = adaptBundleForPdf;
  }

  // Cancel any active PDF export or rename modal on logout or account switch
  function cancelActiveExport() {
    if (window.LazyNotesPDF && typeof window.LazyNotesPDF.cancelExport === 'function') {
      window.LazyNotesPDF.cancelExport();
    }
  }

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
        if (lastUserId !== null) {
          cancelActiveExport();
        }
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
