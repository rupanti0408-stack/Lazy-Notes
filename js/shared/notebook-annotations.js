/**
 * Lazy Notes — Selection Highlighting & Personal Annotations Controller
 *
 * Security & Privacy Invariants:
 * - Strictly in-memory session state (zero localStorage / sessionStorage / indexedDB for notes or annotations).
 * - Strictly DOM-safe (`document.createElement` + `textContent`, zero `innerHTML`).
 * - Never mutates or corrupts the original AI-generated bundle object.
 */

(() => {
  'use strict';

  let surfaceEl = null;
  let annotationsListEl = null;
  let bookmarksListEl = null;
  let toolbarEl = null;
  let activeRange = null;
  let activeHighlightSpan = null;
  let idCounter = 1;

  const state = {
    annotations: [], // { id, highlightId, quote, note }
    passageBookmarks: [] // { id, highlightId, quote }
  };

  function showToast(msg, variant = 'info') {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg, variant);
    }
  }

  function buildFloatingToolbar() {
    if (toolbarEl) return toolbarEl;
    toolbarEl = document.createElement('div');
    toolbarEl.id = 'nb-selection-toolbar';
    toolbarEl.className = 'nb-selection-toolbar no-print';
    toolbarEl.setAttribute('role', 'toolbar');
    toolbarEl.setAttribute('aria-label', 'Text selection tools');
    toolbarEl.hidden = true;

    const colors = [
      { id: 'yellow', label: 'Highlight yellow' },
      { id: 'green', label: 'Highlight green' },
      { id: 'peach', label: 'Highlight peach' }
    ];

    colors.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nb-hl-swatch is-${c.id}`;
      btn.setAttribute('aria-label', c.label);
      btn.title = c.label;
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => applyHighlight(c.id));
      toolbarEl.appendChild(btn);
    });

    const addDivider = () => {
      const sep = document.createElement('span');
      sep.className = 'nb-sel-sep';
      sep.setAttribute('aria-hidden', 'true');
      toolbarEl.appendChild(sep);
    };

    addDivider();

    const makeAction = (label, handler, extraClass = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nb-sel-action ${extraClass}`.trim();
      btn.textContent = label;
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', handler);
      toolbarEl.appendChild(btn);
      return btn;
    };

    makeAction('Copy', handleCopySelection);
    makeAction('Annotate', handleAnnotateSelection);
    makeAction('Bookmark', handleBookmarkSelection);
    toolbarEl._removeBtn = makeAction('Remove', handleRemoveHighlight, 'is-danger');

    document.body.appendChild(toolbarEl);
    return toolbarEl;
  }

  function hideToolbar() {
    if (toolbarEl) toolbarEl.hidden = true;
    activeRange = null;
    activeHighlightSpan = null;
  }

  function positionToolbar(rect) {
    if (!toolbarEl || !rect) return;
    toolbarEl.hidden = false;
    const tbRect = toolbarEl.getBoundingClientRect();
    const top = Math.max(12, rect.top + window.scrollY - tbRect.height - 10);
    const left = Math.min(
      window.innerWidth - tbRect.width - 12,
      Math.max(12, rect.left + window.scrollX + rect.width / 2 - tbRect.width / 2)
    );
    toolbarEl.style.top = `${Math.round(top)}px`;
    toolbarEl.style.left = `${Math.round(left)}px`;
  }

  function wrapRangeWithHighlight(range, color) {
    if (!range || range.collapsed) return null;
    const hlId = `nb-hl-${idCounter++}`;
    const span = document.createElement('mark');
    span.className = `nb-user-hl is-hl-${color}`;
    span.dataset.hlId = hlId;
    span.tabIndex = 0;

    try {
      const contents = range.extractContents();
      span.appendChild(contents);
      range.insertNode(span);
    } catch {
      // Fallback for complex cross-element selections
      const text = range.toString();
      if (!text.trim()) return null;
      span.textContent = text;
      range.deleteContents();
      range.insertNode(span);
    }

    const sel = window.getSelection();
    if (sel) sel.removeAllRanges();
    return span;
  }

  function applyHighlight(color) {
    if (activeHighlightSpan) {
      activeHighlightSpan.classList.remove('is-hl-yellow', 'is-hl-green', 'is-hl-peach');
      activeHighlightSpan.classList.add(`is-hl-${color}`);
      hideToolbar();
      showToast('Highlight updated.', 'success');
      return;
    }
    if (!activeRange) return;
    const span = wrapRangeWithHighlight(activeRange, color);
    hideToolbar();
    if (span) showToast('Passage highlighted.', 'success');
  }

  function handleCopySelection() {
    const text = activeHighlightSpan
      ? activeHighlightSpan.textContent || ''
      : activeRange
        ? activeRange.toString()
        : '';
    if (!text.trim()) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(text.trim())
        .then(() => showToast('Selected text copied.', 'success'))
        .catch(() => showToast('Clipboard blocked by browser.', 'error'));
    }
    hideToolbar();
  }

  function handleAnnotateSelection() {
    let span = activeHighlightSpan;
    if (!span && activeRange) {
      span = wrapRangeWithHighlight(activeRange, 'yellow');
    }
    if (!span) {
      hideToolbar();
      return;
    }
    const hlId = span.dataset.hlId;
    const quote = (span.textContent || '').trim().slice(0, 120);
    hideToolbar();

    // Create an inline editor entry inside the Personal Annotations panel
    const existing = state.annotations.find((a) => a.highlightId === hlId);
    if (!existing) {
      state.annotations.unshift({
        id: `ann-${idCounter++}`,
        highlightId: hlId,
        quote,
        note: '',
        isEditing: true
      });
    } else {
      existing.isEditing = true;
    }
    renderAnnotations();
    if (annotationsListEl) {
      const textarea = annotationsListEl.querySelector('textarea');
      if (textarea) textarea.focus();
    }
  }

  function handleBookmarkSelection() {
    let span = activeHighlightSpan;
    if (!span && activeRange) {
      span = wrapRangeWithHighlight(activeRange, 'peach');
    }
    if (!span) {
      hideToolbar();
      return;
    }
    const hlId = span.dataset.hlId;
    const quote = (span.textContent || '').trim().slice(0, 80);
    hideToolbar();

    if (!state.passageBookmarks.some((b) => b.highlightId === hlId)) {
      state.passageBookmarks.unshift({
        id: `pbk-${idCounter++}`,
        highlightId: hlId,
        quote
      });
      renderPassageBookmarks();
      showToast('Passage bookmarked.', 'success');
    }
  }

  function unwrapHighlightSpan(span) {
    if (!span || !span.parentNode) return;
    const hlId = span.dataset.hlId;
    const parent = span.parentNode;
    while (span.firstChild) {
      parent.insertBefore(span.firstChild, span);
    }
    parent.removeChild(span);
    parent.normalize();

    if (hlId) {
      state.annotations = state.annotations.filter((a) => a.highlightId !== hlId);
      state.passageBookmarks = state.passageBookmarks.filter((b) => b.highlightId !== hlId);
      renderAnnotations();
      renderPassageBookmarks();
    }
  }

  function handleRemoveHighlight() {
    if (activeHighlightSpan) {
      unwrapHighlightSpan(activeHighlightSpan);
      showToast('Highlight removed.');
    }
    hideToolbar();
  }

  function scrollToHighlight(hlId) {
    if (!surfaceEl || !hlId) return;
    const target = surfaceEl.querySelector(`mark.nb-user-hl[data-hl-id="${CSS.escape(hlId)}"]`);
    if (!target) return;
    const details = target.closest('details');
    if (details) details.open = true;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('is-hl-pulse');
    window.setTimeout(() => target.classList.remove('is-hl-pulse'), 900);
  }

  function renderAnnotations() {
    if (!annotationsListEl) return;
    annotationsListEl.replaceChildren();

    if (state.annotations.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'nb-side-empty';
      empty.textContent = 'Select any text in the notebook to highlight or add a personal note.';
      annotationsListEl.appendChild(empty);
      return;
    }

    state.annotations.forEach((ann) => {
      const card = document.createElement('div');
      card.className = 'nb-ann-card';

      const quoteBtn = document.createElement('button');
      quoteBtn.type = 'button';
      quoteBtn.className = 'nb-ann-quote';
      quoteBtn.textContent = `"${ann.quote}"`;
      quoteBtn.addEventListener('click', () => scrollToHighlight(ann.highlightId));
      card.appendChild(quoteBtn);

      if (ann.isEditing) {
        const ta = document.createElement('textarea');
        ta.className = 'nb-ann-input';
        ta.rows = 2;
        ta.maxLength = 600;
        ta.placeholder = 'Write your personal note...';
        ta.value = ann.note;

        const row = document.createElement('div');
        row.className = 'nb-ann-actions';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-primary btn-xs';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', () => {
          const val = ta.value.trim();
          if (!val) {
            state.annotations = state.annotations.filter((x) => x.id !== ann.id);
          } else {
            ann.note = val;
            ann.isEditing = false;
            showToast('Annotation saved for this session.', 'success');
          }
          renderAnnotations();
        });

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-ghost btn-xs';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          if (!ann.note) {
            state.annotations = state.annotations.filter((x) => x.id !== ann.id);
          } else {
            ann.isEditing = false;
          }
          renderAnnotations();
        });

        row.append(cancelBtn, saveBtn);
        card.append(ta, row);
      } else {
        const body = document.createElement('p');
        body.className = 'nb-ann-body';
        body.textContent = ann.note;

        const row = document.createElement('div');
        row.className = 'nb-ann-actions';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-ghost btn-xs';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => {
          ann.isEditing = true;
          renderAnnotations();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-ghost btn-xs';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => {
          state.annotations = state.annotations.filter((x) => x.id !== ann.id);
          renderAnnotations();
          showToast('Annotation deleted.');
        });

        row.append(editBtn, delBtn);
        card.append(body, row);
      }

      annotationsListEl.appendChild(card);
    });
  }

  function renderPassageBookmarks() {
    if (!bookmarksListEl) return;
    bookmarksListEl.querySelectorAll('[data-passage-bookmark]').forEach((n) => n.remove());
    state.passageBookmarks.forEach((bk) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nb-toc-item nb-bookmark-item';
      btn.dataset.passageBookmark = bk.id;
      btn.textContent = `“${bk.quote}”`;
      btn.addEventListener('click', () => scrollToHighlight(bk.highlightId));
      bookmarksListEl.appendChild(btn);
    });
    const emptyMsg = bookmarksListEl.querySelector('.nb-bookmarks-empty');
    if (emptyMsg) {
      emptyMsg.hidden = bookmarksListEl.querySelectorAll('.nb-bookmark-item').length > 0;
    }
  }

  function handleSelectionChange() {
    if (!surfaceEl) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;

    const range = sel.getRangeAt(0);
    const selectedText = sel.toString().trim();
    if (selectedText.length < 2) return;
    if (!surfaceEl.contains(range.commonAncestorContainer)) return;

    // Ignore selections inside buttons or inputs
    const ancestorEl =
      range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    if (ancestorEl && ancestorEl.closest('button, input, textarea, .no-print')) return;

    buildFloatingToolbar();
    activeRange = range.cloneRange();
    activeHighlightSpan = ancestorEl ? ancestorEl.closest('mark.nb-user-hl') : null;
    if (toolbarEl._removeBtn) {
      toolbarEl._removeBtn.hidden = !activeHighlightSpan;
    }
    positionToolbar(range.getBoundingClientRect());
  }

  function reset() {
    state.annotations = [];
    state.passageBookmarks = [];
    hideToolbar();
    renderAnnotations();
    renderPassageBookmarks();
  }

  function mount(options) {
    surfaceEl = options.surfaceEl || null;
    annotationsListEl = options.annotationsListEl || null;
    bookmarksListEl = options.bookmarksListEl || null;
    buildFloatingToolbar();

    if (surfaceEl && surfaceEl.dataset.nbAnnBound !== 'true') {
      surfaceEl.dataset.nbAnnBound = 'true';
      surfaceEl.addEventListener('mouseup', () => {
        window.setTimeout(handleSelectionChange, 10);
      });
      surfaceEl.addEventListener('click', (e) => {
        const hl = e.target && e.target.closest ? e.target.closest('mark.nb-user-hl') : null;
        if (hl) {
          buildFloatingToolbar();
          activeRange = null;
          activeHighlightSpan = hl;
          if (toolbarEl._removeBtn) toolbarEl._removeBtn.hidden = false;
          positionToolbar(hl.getBoundingClientRect());
        }
      });
    }

    document.addEventListener('mousedown', (e) => {
      if (toolbarEl && !toolbarEl.hidden && !toolbarEl.contains(e.target)) {
        const insideHl = e.target && e.target.closest && e.target.closest('mark.nb-user-hl');
        if (!insideHl) hideToolbar();
      }
    });

    renderAnnotations();
  }

  window.LazyNotesAnnotations = {
    mount,
    reset,
    renderPassageBookmarks
  };
})();
