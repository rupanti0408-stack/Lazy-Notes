/**
 * Lazy Notes — Interactive 3-Column Digital Study Notebook Controller (Phases 1-6)
 *
 * Powers:
 * - Independently collapsible Left (TOC/Search/Progress/Bookmarks) & Right (Player/Timestamps/Annotations) sidebars
 * - Bento/Spotify Header Sync (Saved badge, Favourite toggle, Watch on YouTube, Studied stat)
 * - Interactive Table of Contents with scroll-spy & auto-expand
 * - Real-time debounced Search Within Notes (Ctrl/Cmd+Shift+F) with safe DOM <mark> highlights & Prev/Next
 * - "Aa" Reading Preferences popover (Font Size, Line Spacing, Width, Continuous vs Topic-wise, Theme, Reset)
 * - Dual Progress Tracking: Reading Progress % + Study Progress % + Happy Lazy Boo completion celebration
 * - Enhanced Focus Mode (Alt+F, Esc) & Quick Revision Mode (zero extra AI calls)
 * - Collapsible Right-Sidebar Video Player & Selection Highlighting / Personal Annotations
 *
 * Security: Strictly zero `innerHTML`, zero plaintext note web storage.
 */

(() => {
  'use strict';

  const dom = {
    triBody: document.getElementById('tri-body'),
    triSidebarToggle: document.getElementById('tri-sidebar-toggle'),
    newVideoBtn: document.getElementById('new-video-btn'),

    outputSection: document.getElementById('output-section'),
    threeCol: document.getElementById('nb-three-col'),
    leftSidebar: document.getElementById('nb-left-sidebar'),
    rightSidebar: document.getElementById('nb-right-sidebar'),
    drawerBackdrop: document.getElementById('nb-drawer-backdrop'),
    surface: document.getElementById('notebook-surface'),
    revisionSurface: document.getElementById('nb-revision-surface'),
    revisionContent: document.getElementById('nb-revision-content'),

    toggleLeftBtn: document.getElementById('nb-toggle-left-btn'),
    closeLeftBtn: document.getElementById('nb-close-left-btn'),
    toggleRightBtn: document.getElementById('nb-toggle-right-btn'),
    closeRightBtn: document.getElementById('nb-close-right-btn'),
    utilSearchBtn: document.getElementById('nb-util-search-btn'),

    moreBtn: document.getElementById('nb-more-btn'),
    moreDropdown: document.getElementById('nb-more-dropdown'),

    savedStatus: document.getElementById('nb-saved-status'),
    headerStudyStat: document.getElementById('nb-header-study-stat'),
    favBtn: document.getElementById('nb-fav-btn'),
    watchYtLink: document.getElementById('nb-watch-yt-link'),

    focusBtn: document.getElementById('nb-focus-btn'),
    focusExitBar: document.getElementById('nb-focus-exit-bar'),
    focusProgressLabel: document.getElementById('nb-focus-progress-label'),
    exitFocusBtn: document.getElementById('nb-exit-focus-btn'),

    revisionBtn: document.getElementById('nb-revision-btn'),
    exitRevisionBtn: document.getElementById('nb-exit-revision-btn'),
    quickRevSideBtn: document.getElementById('nb-quick-rev-side-btn'),

    prefsBtn: document.getElementById('nb-prefs-btn'),
    prefsPopover: document.getElementById('nb-prefs-popover'),
    prefsResetBtn: document.getElementById('nb-prefs-reset'),

    searchInput: document.getElementById('nb-search-input'),
    searchClearBtn: document.getElementById('nb-search-clear'),
    searchNav: document.getElementById('nb-search-nav'),
    searchCount: document.getElementById('nb-search-count'),
    searchPrevBtn: document.getElementById('nb-search-prev'),
    searchNextBtn: document.getElementById('nb-search-next'),
    searchEmpty: document.getElementById('nb-search-empty'),

    readingPct: document.getElementById('nb-reading-pct'),
    readingBar: document.getElementById('nb-reading-progress'),
    studyPct: document.getElementById('nb-study-pct'),
    studyBar: document.getElementById('nb-study-progress'),
    studyCount: document.getElementById('nb-study-count'),

    tocList: document.getElementById('nb-toc-list'),
    bookmarksList: document.getElementById('nb-bookmarks-list'),
    annotationsList: document.getElementById('nb-annotations-list'),

    expandAllBtn: document.getElementById('nb-expand-all-btn'),
    collapseAllBtn: document.getElementById('nb-collapse-all-btn'),
    drawerExpandBtn: document.getElementById('nb-drawer-expand-btn'),
    drawerCollapseBtn: document.getElementById('nb-drawer-collapse-btn'),

    togglePlayerBtn: document.getElementById('nb-toggle-player-btn'),
    playerCollapseWrap: document.getElementById('nb-player-collapse-wrap'),
    toggleTsBtn: document.getElementById('toggle-timestamps-strip-btn'),
    tsStripWrap: document.getElementById('timestamps-strip-wrap')
  };

  const state = {
    bundle: null,
    savedNoteId: null,
    isFavourite: false,
    studiedTopics: new Set(),
    bookmarkedTopics: new Set(),
    celebratedComplete: false,
    isFocusMode: false,
    isRevisionMode: false,
    leftDrawerOpen: false,
    rightDrawerOpen: false,
    preFocusLeftOpen: false,
    preFocusRightOpen: false,
    searchHits: [],
    activeHitIdx: -1,
    searchTimer: null,
    prefs: null
  };

  function showToast(msg, variantOrOpts = 'info') {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg, variantOrOpts);
    }
  }

  function isOverlayViewport() {
    return window.innerWidth <= 1180;
  }

  function syncDrawerState() {
    if (dom.leftSidebar) {
      dom.leftSidebar.classList.toggle('is-open', state.leftDrawerOpen);
      dom.leftSidebar.setAttribute('aria-hidden', String(!state.leftDrawerOpen));
    }
    if (dom.rightSidebar) {
      dom.rightSidebar.classList.toggle('is-open', state.rightDrawerOpen);
      dom.rightSidebar.setAttribute('aria-hidden', String(!state.rightDrawerOpen));
    }
    if (dom.toggleLeftBtn) {
      dom.toggleLeftBtn.setAttribute('aria-expanded', String(state.leftDrawerOpen));
      dom.toggleLeftBtn.classList.toggle('is-active', state.leftDrawerOpen);
    }
    if (dom.toggleRightBtn) {
      dom.toggleRightBtn.setAttribute('aria-expanded', String(state.rightDrawerOpen));
      dom.toggleRightBtn.classList.toggle('is-active', state.rightDrawerOpen);
    }
    if (dom.threeCol) {
      dom.threeCol.classList.toggle('has-left-drawer', state.leftDrawerOpen);
      dom.threeCol.classList.toggle('has-right-drawer', state.rightDrawerOpen);
    }
    if (dom.drawerBackdrop) {
      const showBackdrop = isOverlayViewport() && (state.leftDrawerOpen || state.rightDrawerOpen);
      dom.drawerBackdrop.hidden = !showBackdrop;
    }
  }

  function setDrawerOpen(side, open) {
    const savedY = window.scrollY;
    const next = Boolean(open);
    if (side === 'left') {
      state.leftDrawerOpen = next;
      if (next && isOverlayViewport()) state.rightDrawerOpen = false;
    } else if (side === 'right') {
      state.rightDrawerOpen = next;
      if (next && isOverlayViewport()) state.leftDrawerOpen = false;
    }
    syncDrawerState();
    window.requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - savedY) > 2) {
        window.scrollTo({ top: savedY, behavior: 'instant' });
      }
      updateReadingProgress();
    });
  }

  function closeAllDrawers() {
    if (!state.leftDrawerOpen && !state.rightDrawerOpen) return;
    state.leftDrawerOpen = false;
    state.rightDrawerOpen = false;
    syncDrawerState();
  }

  function closeMoreMenu() {
    if (dom.moreDropdown) dom.moreDropdown.hidden = true;
    if (dom.moreBtn) dom.moreBtn.setAttribute('aria-expanded', 'false');
  }

  function ensureSidebarTooltips() {
    const sidebar = document.getElementById('workspace-sidebar');
    if (!sidebar) return;
    sidebar.querySelectorAll('.sidebar-link').forEach((link) => {
      if (!link.getAttribute('title')) {
        const span = link.querySelector('span');
        const label = (span && span.textContent ? span.textContent : link.textContent || '').trim();
        if (label) link.setAttribute('title', label);
      }
    });
  }

  /* ==================== Reading & Study Progress (Window Scroll) ==================== */
  function updateReadingProgress() {
    if (!dom.outputSection || dom.outputSection.hidden) return;
    const activeSurface = state.isRevisionMode && dom.revisionSurface && !dom.revisionSurface.hidden
      ? dom.revisionSurface
      : dom.surface;
    if (!activeSurface) return;

    const rect = activeSurface.getBoundingClientRect();
    const surfaceTopDoc = rect.top + window.scrollY;
    const surfaceHeight = activeSurface.offsetHeight;
    const startY = Math.max(0, surfaceTopDoc - 130);
    const endY = surfaceTopDoc + surfaceHeight - window.innerHeight + 48;
    const span = endY - startY;

    let ratio = 0;
    if (span > 24) {
      ratio = Math.min(1, Math.max(0, (window.scrollY - startY) / span));
    } else if (window.scrollY > 24) {
      ratio = 1;
    }

    const pct = Math.round(ratio * 100);
    if (dom.readingBar) dom.readingBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    if (dom.readingPct) dom.readingPct.textContent = `${pct}%`;
    if (dom.focusProgressLabel) dom.focusProgressLabel.textContent = `Reading: ${pct}%`;
  }

  function updateStudyProgress() {
    const topics = (state.bundle && state.bundle.notes && state.bundle.notes.topics) || [];
    const total = topics.length;
    const done = state.studiedTopics.size;
    const ratio = total > 0 ? done / total : 0;
    const pct = Math.round(ratio * 100);

    if (dom.studyBar) dom.studyBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    if (dom.studyPct) dom.studyPct.textContent = `${pct}%`;
    if (dom.studyCount) dom.studyCount.textContent = `${done} of ${total} topics studied`;
    if (dom.headerStudyStat) dom.headerStudyStat.textContent = `${done} / ${total}`;

    // Sync TOC checkmarks
    if (dom.tocList) {
      dom.tocList.querySelectorAll('[data-toc-topic-idx]').forEach((btn) => {
        const idx = Number(btn.getAttribute('data-toc-topic-idx'));
        btn.classList.toggle('is-studied', state.studiedTopics.has(idx));
      });
    }

    if (total > 0 && done === total && !state.celebratedComplete) {
      state.celebratedComplete = true;
      showToast('Look at you, learning smart! All topics completed!', {
        variant: 'success',
        mascotSrc: 'assets/images/ghost-workflow.png',
        durationMs: 4200
      });
    } else if (done < total) {
      state.celebratedComplete = false;
    }
  }

  /* ==================== Interactive TOC & Bookmarks ==================== */
  function scrollToElement(targetEl) {
    if (!targetEl || !dom.surface) return;
    if (state.isRevisionMode) toggleRevisionMode(false);
    const parentTab = targetEl.closest('[data-tab-panel]');
    if (parentTab && parentTab.hidden && state.prefs && state.prefs.layout === 'tabs') {
      const tabName = parentTab.getAttribute('data-tab-panel');
      const tabBtn = document.querySelector(`[data-notes-tab="${tabName}"]`);
      if (tabBtn) tabBtn.click();
    }
    if (targetEl.tagName === 'DETAILS') targetEl.open = true;
    if (isOverlayViewport()) closeAllDrawers();
    const y = targetEl.getBoundingClientRect().top + window.scrollY - 128;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }

  function renderToc() {
    if (!dom.tocList || !state.bundle || !state.bundle.notes) return;
    dom.tocList.replaceChildren();
    const notes = state.bundle.notes;

    const addItem = (label, targetId, opts = {}) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nb-toc-item ${opts.isChild ? 'is-child' : ''}`.trim();
      btn.dataset.tocTarget = targetId;
      if (typeof opts.topicIdx === 'number') {
        btn.dataset.tocTopicIdx = String(opts.topicIdx);
        btn.classList.toggle('is-studied', state.studiedTopics.has(opts.topicIdx));
      }
      btn.textContent = label;
      btn.addEventListener('click', () => {
        const target = document.getElementById(targetId);
        scrollToElement(target);
        dom.tocList.querySelectorAll('.nb-toc-item').forEach((b) => b.classList.toggle('is-active', b === btn));
      });
      dom.tocList.appendChild(btn);
    };

    addItem('Overview & Summary', 'nb-sec-summary');
    (notes.topics || []).forEach((t, idx) => {
      addItem(`${idx + 1}. ${t.heading || 'Topic'}`, `topic-section-${idx}`, { isChild: true, topicIdx: idx });
    });
    if ((notes.definitions && notes.definitions.length) || (notes.coreConcepts && notes.coreConcepts.length)) {
      addItem('Key Concepts', 'nb-sec-concepts');
    }
    if (notes.keyTakeaways && notes.keyTakeaways.length) {
      addItem('Key Takeaways', 'nb-sec-takeaways');
    }
  }

  function renderTopicBookmarks() {
    if (!dom.bookmarksList || !state.bundle || !state.bundle.notes) return;
    dom.bookmarksList.querySelectorAll('[data-topic-bookmark]').forEach((n) => n.remove());
    const topics = state.bundle.notes.topics || [];
    state.bookmarkedTopics.forEach((idx) => {
      const topic = topics[idx];
      if (!topic) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nb-toc-item nb-bookmark-item';
      btn.dataset.topicBookmark = String(idx);
      btn.textContent = `${idx + 1}. ${topic.heading || 'Topic'}`;
      btn.addEventListener('click', () => scrollToElement(document.getElementById(`topic-section-${idx}`)));
      dom.bookmarksList.appendChild(btn);
    });
    const emptyMsg = dom.bookmarksList.querySelector('.nb-bookmarks-empty');
    if (emptyMsg) {
      emptyMsg.hidden = dom.bookmarksList.querySelectorAll('.nb-bookmark-item').length > 0;
    }
  }

  function enhanceTopicChapters() {
    if (!dom.surface) return;
    const chapters = dom.surface.querySelectorAll('#topic-notes-list details.nb-chapter');
    chapters.forEach((details, idx) => {
      const summary = details.querySelector('summary');
      if (!summary || summary.dataset.nbEnhanced === 'true') return;
      summary.dataset.nbEnhanced = 'true';

      const controls = document.createElement('span');
      controls.className = 'nb-chapter-tools no-print';

      const studiedBtn = document.createElement('button');
      studiedBtn.type = 'button';
      studiedBtn.className = 'nb-mini-chip';
      studiedBtn.textContent = state.studiedTopics.has(idx) ? '\u2713 Studied' : 'Mark Studied';
      studiedBtn.setAttribute('aria-pressed', String(state.studiedTopics.has(idx)));
      studiedBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (state.studiedTopics.has(idx)) {
          state.studiedTopics.delete(idx);
          studiedBtn.textContent = 'Mark Studied';
          studiedBtn.classList.remove('is-done');
          studiedBtn.setAttribute('aria-pressed', 'false');
          details.classList.remove('is-topic-studied');
        } else {
          state.studiedTopics.add(idx);
          studiedBtn.textContent = '\u2713 Studied';
          studiedBtn.classList.add('is-done');
          studiedBtn.setAttribute('aria-pressed', 'true');
          details.classList.add('is-topic-studied');
        }
        updateStudyProgress();
      });

      const bkBtn = document.createElement('button');
      bkBtn.type = 'button';
      bkBtn.className = 'nb-mini-chip';
      bkBtn.textContent = state.bookmarkedTopics.has(idx) ? '\u2605 Saved' : '\u2606 Bookmark';
      bkBtn.setAttribute('aria-pressed', String(state.bookmarkedTopics.has(idx)));
      bkBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (state.bookmarkedTopics.has(idx)) {
          state.bookmarkedTopics.delete(idx);
          bkBtn.textContent = '\u2606 Bookmark';
          bkBtn.classList.remove('is-bookmarked');
          bkBtn.setAttribute('aria-pressed', 'false');
        } else {
          state.bookmarkedTopics.add(idx);
          bkBtn.textContent = '\u2605 Saved';
          bkBtn.classList.add('is-bookmarked');
          bkBtn.setAttribute('aria-pressed', 'true');
          showToast('Topic bookmarked.', 'success');
        }
        renderTopicBookmarks();
      });

      controls.append(studiedBtn, bkBtn);
      const copyBtn = summary.querySelector('.nb-chapter-copy');
      if (copyBtn) {
        summary.insertBefore(controls, copyBtn);
      } else {
        summary.appendChild(controls);
      }

      details.addEventListener('toggle', () => {
        window.requestAnimationFrame(updateReadingProgress);
      });
    });
  }

  /* ==================== Search Within Notes (Safe DOM <mark> + Prev/Next) ==================== */
  function clearSearchHighlights() {
    if (!dom.surface) return;
    dom.surface.querySelectorAll('mark.nb-search-hit').forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    });
    state.searchHits = [];
    state.activeHitIdx = -1;
  }

  function jumpToSearchHit(index) {
    if (!state.searchHits.length) return;
    const len = state.searchHits.length;
    state.activeHitIdx = ((index % len) + len) % len;
    state.searchHits.forEach((m, i) => m.classList.toggle('is-current-hit', i === state.activeHitIdx));
    const current = state.searchHits[state.activeHitIdx];
    if (current) {
      const details = current.closest('details');
      if (details) details.open = true;
      current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (dom.searchCount) {
      dom.searchCount.textContent = `${state.activeHitIdx + 1} / ${len}`;
    }
  }

  function runNotebookSearch(rawQuery) {
    clearSearchHighlights();
    const query = String(rawQuery || '').trim();
    if (dom.searchClearBtn) dom.searchClearBtn.hidden = !query;

    if (query.length < 2) {
      if (dom.searchNav) dom.searchNav.hidden = true;
      if (dom.searchEmpty) dom.searchEmpty.hidden = true;
      return;
    }

    if (state.isRevisionMode) toggleRevisionMode(false);
    if (state.prefs && state.prefs.layout === 'tabs') {
      // Ensure all panels are searchable in continuous view
      applyPrefChange('layout', 'continuous');
    }

    const lower = query.toLowerCase();
    const walker = document.createTreeWalker(dom.surface, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p || p.closest('button, input, textarea, script, style, .no-print')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const textNodes = [];
    let n;
    while ((n = walker.nextNode())) textNodes.push(n);

    textNodes.forEach((textNode) => {
      const val = textNode.nodeValue || '';
      const valLower = val.toLowerCase();
      if (!valLower.includes(lower)) return;

      const frag = document.createDocumentFragment();
      let idx = 0;
      let pos;
      while ((pos = valLower.indexOf(lower, idx)) !== -1) {
        if (pos > idx) frag.appendChild(document.createTextNode(val.slice(idx, pos)));
        const mark = document.createElement('mark');
        mark.className = 'nb-search-hit';
        mark.textContent = val.slice(pos, pos + query.length);
        frag.appendChild(mark);
        state.searchHits.push(mark);
        idx = pos + query.length;
      }
      if (idx < val.length) frag.appendChild(document.createTextNode(val.slice(idx)));
      if (textNode.parentNode) textNode.parentNode.replaceChild(frag, textNode);
    });

    if (state.searchHits.length > 0) {
      if (dom.searchEmpty) dom.searchEmpty.hidden = true;
      if (dom.searchNav) dom.searchNav.hidden = false;
      jumpToSearchHit(0);
    } else {
      if (dom.searchNav) dom.searchNav.hidden = true;
      if (dom.searchEmpty) dom.searchEmpty.hidden = false;
    }
  }

  /* ==================== Reading Preferences ("Aa") ==================== */
  function syncPrefsUI() {
    if (!dom.prefsPopover || !state.prefs) return;
    dom.prefsPopover.querySelectorAll('[data-pref-key]').forEach((btn) => {
      const k = btn.getAttribute('data-pref-key');
      const v = btn.getAttribute('data-pref-val');
      btn.classList.toggle('is-active', state.prefs[k] === v);
    });
    const isContinuous = state.prefs.layout === 'continuous';
    if (dom.surface) {
      dom.surface.querySelectorAll('.nb-section-block').forEach((sec) => {
        if (isContinuous) sec.hidden = false;
      });
    }
    const modeTabs = document.querySelector('.nb-mode-tabs');
    if (modeTabs) modeTabs.hidden = isContinuous;
  }

  function applyPrefChange(key, value) {
    if (!state.prefs || !window.LazyNotesReadingPrefs) return;
    state.prefs[key] = value;
    window.LazyNotesReadingPrefs.save(state.prefs);
    window.LazyNotesReadingPrefs.apply(dom.surface, state.prefs);
    syncPrefsUI();
    window.requestAnimationFrame(updateReadingProgress);
  }

  /* ==================== Focus Mode & Quick Revision Mode ==================== */
  function toggleFocusMode(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !state.isFocusMode;
    if (next === state.isFocusMode) return;
    const savedY = window.scrollY;

    if (next) {
      state.preFocusLeftOpen = state.leftDrawerOpen;
      state.preFocusRightOpen = state.rightDrawerOpen;
      closeAllDrawers();
      closeMoreMenu();
    }

    state.isFocusMode = next;
    document.body.classList.toggle('is-nb-focus-mode', next);
    if (dom.focusBtn) dom.focusBtn.setAttribute('aria-pressed', String(next));
    if (dom.focusExitBar) dom.focusExitBar.hidden = !next;

    if (!next) {
      state.leftDrawerOpen = state.preFocusLeftOpen;
      state.rightDrawerOpen = state.preFocusRightOpen;
      syncDrawerState();
    }

    window.requestAnimationFrame(() => {
      window.scrollTo({ top: savedY, behavior: 'instant' });
      updateReadingProgress();
    });
  }

  function buildRevisionSheet() {
    if (!dom.revisionContent || !state.bundle || !state.bundle.notes) return;
    dom.revisionContent.replaceChildren();
    const notes = state.bundle.notes;
    const fmt = window.LazyNotesFormatter || null;

    const addSection = (title) => {
      const sec = document.createElement('div');
      sec.className = 'nb-subsection';
      const h = document.createElement('h4');
      h.className = 'nb-section-heading';
      h.textContent = title;
      sec.appendChild(h);
      dom.revisionContent.appendChild(sec);
      return sec;
    };

    if (notes.summary || notes.overview) {
      const sec = addSection('Quick Summary');
      const p = document.createElement('p');
      p.className = 'nb-summary';
      p.textContent = notes.summary || notes.overview;
      sec.appendChild(p);
    }

    // Collect all formulas across topics
    const allFormulas = [];
    (notes.topics || []).forEach((t) => {
      (t.formulas || []).forEach((f) => {
        if (f && String(f).trim()) allFormulas.push(String(f).trim());
      });
    });
    if (allFormulas.length > 0) {
      const sec = addSection('Essential Formulas');
      allFormulas.forEach((f) => {
        if (fmt) sec.appendChild(fmt.createFormulaBox(f));
        else {
          const d = document.createElement('div');
          d.className = 'nb-formula-box';
          d.textContent = f;
          sec.appendChild(d);
        }
      });
    }

    if (Array.isArray(notes.definitions) && notes.definitions.length > 0) {
      const sec = addSection('Key Definitions');
      const dl = document.createElement('dl');
      dl.className = 'nb-definitions-list';
      notes.definitions.forEach((d) => {
        const dt = document.createElement('dt');
        dt.className = 'nb-def-term';
        dt.textContent = d.term || '';
        const dd = document.createElement('dd');
        dd.className = 'nb-def-desc';
        if (fmt) fmt.appendRichStudyText(dd, d.definition || '');
        else dd.textContent = d.definition || '';
        dl.append(dt, dd);
      });
      sec.appendChild(dl);
    }

    if (Array.isArray(notes.keyTakeaways) && notes.keyTakeaways.length > 0) {
      const sec = addSection('Key Takeaways');
      const ul = document.createElement('ul');
      ul.className = 'nb-bullet-list';
      notes.keyTakeaways.forEach((item) => {
        const li = document.createElement('li');
        if (fmt) fmt.appendRichStudyText(li, String(item), { highlightLeadTerm: true });
        else li.textContent = String(item);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }

    if (Array.isArray(notes.quickRevisionPoints) && notes.quickRevisionPoints.length > 0) {
      const sec = addSection('60-Second Revision Checklist');
      const ul = document.createElement('ul');
      ul.className = 'nb-bullet-list';
      notes.quickRevisionPoints.forEach((pt) => {
        const li = document.createElement('li');
        if (fmt) fmt.appendRichStudyText(li, String(pt), { highlightLeadTerm: true });
        else li.textContent = String(pt);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }
  }

  function toggleRevisionMode(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !state.isRevisionMode;
    state.isRevisionMode = next;
    if (dom.revisionBtn) {
      dom.revisionBtn.setAttribute('aria-pressed', String(next));
      dom.revisionBtn.classList.toggle('is-active', next);
    }
    if (next) buildRevisionSheet();
    if (dom.surface) dom.surface.hidden = next;
    if (dom.revisionSurface) dom.revisionSurface.hidden = !next;
    window.requestAnimationFrame(updateReadingProgress);
  }

  /* ==================== Scroll-Spy Active TOC Highlight (Window Scroll) ==================== */
  function updateTocScrollSpy() {
    if (!dom.surface || !dom.tocList || state.isRevisionMode || !dom.outputSection || dom.outputSection.hidden) return;
    const thresholdY = 148;
    const items = Array.from(dom.tocList.querySelectorAll('.nb-toc-item[data-toc-target]'));
    let activeBtn = items[0] || null;
    for (const btn of items) {
      const el = document.getElementById(btn.dataset.tocTarget);
      if (el && !el.hidden && el.getBoundingClientRect().top <= thresholdY) {
        activeBtn = btn;
      }
    }
    items.forEach((b) => b.classList.toggle('is-active', b === activeBtn));
  }

  /* ==================== Event Bindings ==================== */
  function bindEvents() {
    if (dom.toggleLeftBtn) {
      dom.toggleLeftBtn.addEventListener('click', () => setDrawerOpen('left', !state.leftDrawerOpen));
    }
    if (dom.closeLeftBtn) {
      dom.closeLeftBtn.addEventListener('click', () => setDrawerOpen('left', false));
    }
    if (dom.toggleRightBtn) {
      dom.toggleRightBtn.addEventListener('click', () => setDrawerOpen('right', !state.rightDrawerOpen));
    }
    if (dom.closeRightBtn) {
      dom.closeRightBtn.addEventListener('click', () => setDrawerOpen('right', false));
    }
    if (dom.drawerBackdrop) {
      dom.drawerBackdrop.addEventListener('click', closeAllDrawers);
    }
    if (dom.utilSearchBtn) {
      dom.utilSearchBtn.addEventListener('click', () => {
        setDrawerOpen('left', true);
        window.requestAnimationFrame(() => {
          if (dom.searchInput) {
            dom.searchInput.focus();
            dom.searchInput.select();
          }
        });
      });
    }

    // Secondary Actions 3-Dot Overflow Menu
    if (dom.moreBtn && dom.moreDropdown) {
      dom.moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = dom.moreDropdown.hidden;
        dom.moreDropdown.hidden = !willOpen;
        dom.moreBtn.setAttribute('aria-expanded', String(willOpen));
      });
      document.addEventListener('click', (e) => {
        if (!dom.moreDropdown.hidden && !dom.moreDropdown.contains(e.target) && e.target !== dom.moreBtn) {
          closeMoreMenu();
        }
      });
    }

    if (dom.newVideoBtn) {
      dom.newVideoBtn.addEventListener('click', () => {
        closeAllDrawers();
        closeMoreMenu();
        if (dom.triBody && window.innerWidth > 1080) {
          dom.triBody.classList.remove('is-sidebar-collapsed');
          if (dom.triSidebarToggle) dom.triSidebarToggle.setAttribute('aria-expanded', 'true');
        }
      });
    }

    if (dom.togglePlayerBtn && dom.playerCollapseWrap) {
      dom.togglePlayerBtn.addEventListener('click', () => {
        const hidden = !dom.playerCollapseWrap.hidden;
        dom.playerCollapseWrap.hidden = hidden;
        dom.togglePlayerBtn.setAttribute('aria-expanded', String(!hidden));
        dom.togglePlayerBtn.textContent = hidden ? 'Show' : 'Hide';
      });
    }

    if (dom.toggleTsBtn && dom.tsStripWrap) {
      dom.toggleTsBtn.addEventListener('click', () => {
        const hidden = !dom.tsStripWrap.hidden;
        dom.tsStripWrap.hidden = hidden;
        dom.toggleTsBtn.setAttribute('aria-expanded', String(!hidden));
        dom.toggleTsBtn.textContent = hidden ? 'Show' : 'Hide';
      });
    }

    const expandAllTopics = () => {
      if (!dom.surface) return;
      dom.surface.querySelectorAll('#topic-notes-list details.nb-chapter').forEach((d) => (d.open = true));
      closeMoreMenu();
      window.requestAnimationFrame(updateReadingProgress);
    };
    const collapseAllTopics = () => {
      if (!dom.surface) return;
      dom.surface.querySelectorAll('#topic-notes-list details.nb-chapter').forEach((d) => (d.open = false));
      closeMoreMenu();
      window.requestAnimationFrame(updateReadingProgress);
    };
    if (dom.expandAllBtn) dom.expandAllBtn.addEventListener('click', expandAllTopics);
    if (dom.collapseAllBtn) dom.collapseAllBtn.addEventListener('click', collapseAllTopics);
    if (dom.drawerExpandBtn) dom.drawerExpandBtn.addEventListener('click', expandAllTopics);
    if (dom.drawerCollapseBtn) dom.drawerCollapseBtn.addEventListener('click', collapseAllTopics);

    if (dom.searchInput) {
      dom.searchInput.addEventListener('input', () => {
        window.clearTimeout(state.searchTimer);
        state.searchTimer = window.setTimeout(() => runNotebookSearch(dom.searchInput.value), 160);
      });
      dom.searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && state.searchHits.length) {
          e.preventDefault();
          jumpToSearchHit(e.shiftKey ? state.activeHitIdx - 1 : state.activeHitIdx + 1);
        }
      });
    }
    if (dom.searchClearBtn) {
      dom.searchClearBtn.addEventListener('click', () => {
        if (dom.searchInput) dom.searchInput.value = '';
        runNotebookSearch('');
        if (dom.searchInput) dom.searchInput.focus();
      });
    }
    if (dom.searchPrevBtn) dom.searchPrevBtn.addEventListener('click', () => jumpToSearchHit(state.activeHitIdx - 1));
    if (dom.searchNextBtn) dom.searchNextBtn.addEventListener('click', () => jumpToSearchHit(state.activeHitIdx + 1));

    if (dom.focusBtn) dom.focusBtn.addEventListener('click', () => toggleFocusMode());
    if (dom.exitFocusBtn) dom.exitFocusBtn.addEventListener('click', () => toggleFocusMode(false));

    if (dom.revisionBtn) dom.revisionBtn.addEventListener('click', () => toggleRevisionMode());
    if (dom.exitRevisionBtn) dom.exitRevisionBtn.addEventListener('click', () => toggleRevisionMode(false));
    if (dom.quickRevSideBtn) dom.quickRevSideBtn.addEventListener('click', () => toggleRevisionMode());

    // "Aa" Preferences Popover
    if (dom.prefsBtn && dom.prefsPopover) {
      dom.prefsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = dom.prefsPopover.hidden;
        dom.prefsPopover.hidden = !open;
        dom.prefsBtn.setAttribute('aria-expanded', String(open));
      });
      document.addEventListener('click', (e) => {
        if (!dom.prefsPopover.hidden && !dom.prefsPopover.contains(e.target) && e.target !== dom.prefsBtn) {
          dom.prefsPopover.hidden = true;
          dom.prefsBtn.setAttribute('aria-expanded', 'false');
        }
      });
      dom.prefsPopover.querySelectorAll('[data-pref-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          applyPrefChange(btn.getAttribute('data-pref-key'), btn.getAttribute('data-pref-val'));
        });
      });
      dom.prefsPopover.querySelectorAll('[data-pref-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.getAttribute('data-pref-theme');
          if (window.LazyNotesTheme && typeof window.LazyNotesTheme.setPreference === 'function') {
            window.LazyNotesTheme.setPreference(mode);
          } else if (mode === 'light' || mode === 'dark') {
            document.documentElement.setAttribute('data-theme', mode);
          }
        });
      });
    }
    if (dom.prefsResetBtn && window.LazyNotesReadingPrefs) {
      dom.prefsResetBtn.addEventListener('click', () => {
        state.prefs = window.LazyNotesReadingPrefs.reset();
        window.LazyNotesReadingPrefs.apply(dom.surface, state.prefs);
        syncPrefsUI();
        showToast('Reading preferences reset to default.');
      });
    }

    if (dom.favBtn) {
      dom.favBtn.addEventListener('click', async () => {
        if (!state.savedNoteId || !window.LazyNotesCrypto) return;
        const prevFav = Boolean(state.isFavourite);
        const nextFav = !prevFav;

        // Optimistic instant UI update (roll back cleanly if backend fails)
        state.isFavourite = nextFav;
        dom.favBtn.classList.add('is-fav-pop');
        dom.favBtn.textContent = nextFav ? '\u2605 Favourited' : '\u2606 Favourite';
        dom.favBtn.setAttribute('aria-pressed', String(nextFav));
        showToast(nextFav ? 'Added to Favourites.' : 'Removed from Favourites.', 'success');
        dom.favBtn.disabled = true;

        try {
          await window.LazyNotesCrypto.toggleFavouriteNote(state.savedNoteId, nextFav);
        } catch (err) {
          state.isFavourite = prevFav;
          dom.favBtn.textContent = prevFav ? '\u2605 Favourited' : '\u2606 Favourite';
          dom.favBtn.setAttribute('aria-pressed', String(prevFav));
          showToast((err && err.message) || 'Could not update favourite.', 'error');
        } finally {
          dom.favBtn.disabled = false;
        }
      });
    }

    window.addEventListener(
      'scroll',
      () => {
        updateReadingProgress();
        updateTocScrollSpy();
      },
      { passive: true }
    );
    window.addEventListener(
      'resize',
      () => {
        syncDrawerState();
        updateReadingProgress();
      },
      { passive: true }
    );

    // Notebook Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      if (!dom.outputSection || dom.outputSection.hidden) return;
      const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setDrawerOpen('left', true);
        if (dom.searchInput) {
          dom.searchInput.focus();
          dom.searchInput.select();
        }
      } else if (!isTyping && e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFocusMode();
      } else if (!isTyping && e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setDrawerOpen('left', !state.leftDrawerOpen);
      } else if (e.key === 'Escape') {
        if (dom.moreDropdown && !dom.moreDropdown.hidden) {
          closeMoreMenu();
        } else if (dom.prefsPopover && !dom.prefsPopover.hidden) {
          dom.prefsPopover.hidden = true;
          if (dom.prefsBtn) dom.prefsBtn.setAttribute('aria-expanded', 'false');
        } else if (state.isFocusMode) {
          toggleFocusMode(false);
        } else if (state.leftDrawerOpen || state.rightDrawerOpen) {
          closeAllDrawers();
        }
      }
    });
  }

  function onBundleRendered(bundle, savedMeta) {
    state.bundle = bundle;
    state.savedNoteId = savedMeta && savedMeta.id ? savedMeta.id : null;
    state.isFavourite = Boolean(savedMeta && savedMeta.isFavourite);
    state.studiedTopics.clear();
    state.bookmarkedTopics.clear();
    state.celebratedComplete = false;
    toggleRevisionMode(false);
    toggleFocusMode(false);
    closeAllDrawers();
    closeMoreMenu();
    clearSearchHighlights();
    if (dom.searchInput) dom.searchInput.value = '';
    if (dom.searchNav) dom.searchNav.hidden = true;
    if (dom.searchEmpty) dom.searchEmpty.hidden = true;

    // Auto-prefer compact 68px desktop navigation rail when reading a notebook
    if (dom.triBody && window.innerWidth > 1080) {
      dom.triBody.classList.add('is-sidebar-collapsed');
      if (dom.triSidebarToggle) dom.triSidebarToggle.setAttribute('aria-expanded', 'false');
      ensureSidebarTooltips();
    }

    if (dom.savedStatus) {
      dom.savedStatus.textContent = state.savedNoteId ? 'Saved' : 'Unsaved';
      dom.savedStatus.classList.toggle('is-saved', Boolean(state.savedNoteId));
    }
    if (dom.favBtn) {
      dom.favBtn.hidden = !state.savedNoteId;
      dom.favBtn.textContent = state.isFavourite ? '\u2605 Favourited' : '\u2606 Favourite';
      dom.favBtn.setAttribute('aria-pressed', String(state.isFavourite));
    }
    if (dom.watchYtLink && bundle && bundle.meta && bundle.meta.canonicalUrl) {
      dom.watchYtLink.href = bundle.meta.canonicalUrl;
    }

    enhanceTopicChapters();
    renderToc();
    renderTopicBookmarks();
    updateStudyProgress();

    if (window.LazyNotesAnnotations) {
      window.LazyNotesAnnotations.reset();
    }

    syncPrefsUI();
    window.requestAnimationFrame(() => {
      updateReadingProgress();
      updateTocScrollSpy();
    });
  }

  function onNoteSaved(noteId) {
    state.savedNoteId = noteId || 'saved';
    if (dom.savedStatus) {
      dom.savedStatus.textContent = 'Saved';
      dom.savedStatus.classList.add('is-saved');
    }
    if (dom.favBtn) {
      dom.favBtn.hidden = false;
      dom.favBtn.textContent = '\u2606 Favourite';
      dom.favBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function init() {
    if (window.LazyNotesReadingPrefs) {
      state.prefs = window.LazyNotesReadingPrefs.load();
      window.LazyNotesReadingPrefs.apply(dom.surface, state.prefs);
    }
    if (window.LazyNotesAnnotations) {
      window.LazyNotesAnnotations.mount({
        surfaceEl: dom.surface,
        annotationsListEl: dom.annotationsList,
        bookmarksListEl: dom.bookmarksList
      });
    }
    bindEvents();
    syncDrawerState();
    window.setTimeout(ensureSidebarTooltips, 300);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.LazyNotesInteractive = {
    onBundleRendered,
    onNoteSaved,
    toggleFocusMode,
    toggleRevisionMode
  };
})();
