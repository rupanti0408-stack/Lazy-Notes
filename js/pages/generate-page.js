/**
 * Lazy Notes — 3-Section Workspace & Notion-Style Study Notebook Controller (`generate.html`)
 *
 * - Reuses existing `validate-url`, `generate-notes`, `notes-crypto`, and `LazyNotesPDF`.
 * - Collapsible Left User Sidebar (real user profile + live quota).
 * - Centre YouTube URL generator with Paste button, validation, progress steps.
 * - Right Expandable Notion-style Study Notebook with floating glass tabs,
 *   Focus Mode, Table of Contents, Search Within Notes, Expand/Collapse Topics,
 *   and Adjustable Reading Font Size (A- / A / A+).
 * - Renders all content strictly via `textContent` (zero `innerHTML`); zero web storage for notes.
 */

(() => {
  'use strict';

  const ALLOWED_YT_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'www.youtu.be'
  ]);

  const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const dom = {
    workspaceRoot: document.getElementById('workspace-root'),
    triBody: document.getElementById('tri-body'),
    triStage: document.getElementById('workspace-main'),
    generatorPane: document.getElementById('generator-pane'),
    sidebar: document.getElementById('workspace-sidebar'),
    sidebarBackdrop: document.getElementById('sidebar-backdrop'),
    sidebarToggleBtn: document.getElementById('tri-sidebar-toggle'),
    triUserAvatar: document.getElementById('tri-user-avatar'),
    triUserName: document.getElementById('tri-user-name'),
    triUserQuota: document.getElementById('tri-user-quota'),

    form: document.getElementById('note-generator-form'),
    inputGroup: document.getElementById('url-input-group'),
    urlInput: document.getElementById('youtube-url-input'),
    pasteUrlBtn: document.getElementById('paste-url-btn'),
    clearUrlBtn: document.getElementById('clear-url-btn'),
    generateBtn: document.getElementById('generate-btn'),
    urlError: document.getElementById('url-error'),
    urlErrorText: document.getElementById('url-error-text'),
    retryBtn: document.getElementById('retry-btn'),
    serviceAlert: document.getElementById('generation-service-alert'),
    serviceAlertTitle: document.getElementById('service-alert-title'),
    serviceAlertText: document.getElementById('service-alert-text'),
    serviceAlertMeta: document.getElementById('service-alert-meta'),
    serviceRetryBtn: document.getElementById('service-retry-btn'),
    quotaStatusPill: document.getElementById('quota-status-pill'),
    samplePills: document.querySelectorAll('.sample-pill'),

    processingSection: document.getElementById('processing-section'),
    processingTitle: document.getElementById('processing-title'),
    processingSubtitle: document.getElementById('processing-subtitle'),
    progressBar: document.getElementById('progress-bar'),
    progressFill: document.getElementById('progress-fill'),
    processingSteps: document.querySelectorAll('.proc-step'),
    cancelProcessingBtn: document.getElementById('cancel-processing-btn'),
    booSuccessBanner: document.getElementById('boo-success-banner'),

    outputSection: document.getElementById('output-section'),
    notebookSurface: document.getElementById('notebook-surface'),
    readingProgress: document.getElementById('nb-reading-progress'),
    copySummaryBtn: document.getElementById('copy-summary-section-btn'),
    printDate: document.getElementById('print-date'),
    printSourceUrl: document.getElementById('print-source-url'),
    readingTimeChip: document.getElementById('reading-time-chip'),
    timeSavedChip: document.getElementById('time-saved-chip'),
    saveNoteBtn: document.getElementById('save-note-btn'),
    copyNotesBtn: document.getElementById('copy-notes-btn'),
    toolbarPdfBtn: document.getElementById('toolbar-pdf-btn'),
    newVideoBtn: document.getElementById('new-video-btn'),

    notesTocPills: document.getElementById('notes-toc-pills'),

    videoThumbnail: document.getElementById('video-thumbnail'),
    videoDuration: document.getElementById('video-duration'),
    videoCategory: document.getElementById('video-category'),
    videoChannel: document.getElementById('video-channel'),
    outputVideoTitle: document.getElementById('output-video-title'),
    videoOverview: document.getElementById('video-overview'),
    videoSummary: document.getElementById('video-summary'),

    topicNotesList: document.getElementById('topic-notes-list'),
    definitionsCard: document.getElementById('definitions-card'),
    definitionsList: document.getElementById('definitions-list'),
    keyTakeawaysList: document.getElementById('key-takeaways-list'),
    keyTakeawaysBullets: document.getElementById('key-takeaways-bullets'),
    revisionCard: document.getElementById('revision-card'),
    revisionList: document.getElementById('revision-list'),
    timestampsList: document.getElementById('timestamps-list'),
    inlinePlayerPlaceholder: document.getElementById('inline-player-placeholder'),
    inlinePlayerPoster: document.getElementById('inline-player-poster'),
    inlinePlayerLoadBtn: document.getElementById('inline-player-load-btn'),
    inlinePlayerStage: document.getElementById('inline-player-stage'),
    inlineYtMount: document.getElementById('inline-yt-mount'),
    inlinePlayerBlocked: document.getElementById('inline-player-blocked'),
    inlinePlayerBlockedMsg: document.getElementById('inline-player-blocked-msg'),
    inlinePlayerBlockedLink: document.getElementById('inline-player-blocked-link'),
    inlinePlayerActiveLabel: document.getElementById('inline-player-active-label'),
    inlinePlayerExternalLink: document.getElementById('inline-player-external-link'),
    toggleTimestampsStripBtn: document.getElementById('toggle-timestamps-strip-btn'),
    timestampsStripWrap: document.getElementById('timestamps-strip-wrap'),
    timestampsSplitLayout: document.querySelector('.timestamps-split-layout'),
    downloadPdfBtn: document.getElementById('download-pdf-btn')
  };

  const state = {
    isProcessing: false,
    activeRequestId: 0,
    progressTimers: [],
    retryCountdownTimer: null,
    lastSubmittedUrl: '',
    currentBundle: null,
    activeSavedNoteId: null,
    activeSavedFavourite: false,
    activeTab: 'summary',
    searchQuery: '',
    inlinePlayer: {
      apiPromise: null,
      instance: null,
      videoId: '',
      isReady: false,
      isBlocked: false,
      pendingSeekSeconds: null,
      activeSeconds: 0,
      activeFormatted: '00:00',
      activeUrl: '#'
    }
  };

  function showToast(msg) {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg);
    }
  }

  function hasUnsavedNotes() {
    return Boolean(state.currentBundle && !state.activeSavedNoteId);
  }

  function getNavigationGuardState() {
    if (state.isProcessing) {
      return {
        mode: 'generating',
        title: 'Leaving already?',
        description: 'Your notes are still being generated. Leaving this page may interrupt the process.',
        stayLabel: 'Stay here',
        leaveLabel: 'Leave anyway'
      };
    }
    if (hasUnsavedNotes()) {
      return {
        mode: 'unsaved',
        title: 'Unsaved study notes',
        description: 'You have generated notes that haven’t been saved to My Notes yet. Leaving this page may lose them.',
        stayLabel: 'Stay here',
        leaveLabel: 'Leave anyway'
      };
    }
    return null;
  }

  function syncNavGuard() {
    if (window.LazyNotesNavGuard && typeof window.LazyNotesNavGuard.syncBeforeUnload === 'function') {
      window.LazyNotesNavGuard.syncBeforeUnload();
    }
  }

  if (window.LazyNotesNavGuard && typeof window.LazyNotesNavGuard.register === 'function') {
    window.LazyNotesNavGuard.register(getNavigationGuardState);
  }

  function getInitials(name, email) {
    const src = (name || email || 'LN').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return src.slice(0, 2).toUpperCase();
  }

  function renderSidebarProfile(snapshot) {
    const profile = snapshot && snapshot.profile;
    const user = snapshot && snapshot.user;
    const fullName = (profile && profile.fullName) || (user && user.email) || 'Learner';
    const avatarUrl = (profile && profile.avatarUrl) || '';

    if (dom.triUserName) dom.triUserName.textContent = fullName;
    if (dom.triUserAvatar) {
      dom.triUserAvatar.replaceChildren();
      if (avatarUrl && /^(?:https:\/\/|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$)/i.test(avatarUrl)) {
        const img = document.createElement('img');
        img.src = avatarUrl;
        img.alt = fullName;
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => {
          dom.triUserAvatar.replaceChildren(document.createTextNode(getInitials(fullName, user && user.email)));
        });
        dom.triUserAvatar.appendChild(img);
      } else {
        dom.triUserAvatar.textContent = getInitials(fullName, user && user.email);
      }
    }
  }

  function bindSidebarCollapse() {
    const isMobile = () => window.innerWidth <= 1080;

    function playDrawerReveal() {
      if (!dom.sidebar) return;
      dom.sidebar.classList.remove('is-drawer-revealing');
      void dom.sidebar.offsetWidth;
      dom.sidebar.classList.add('is-drawer-revealing');
    }

    function setMobileOpen(open) {
      if (dom.sidebar) dom.sidebar.classList.toggle('is-open', open);
      if (dom.sidebarBackdrop) dom.sidebarBackdrop.hidden = !open;
      if (dom.sidebarToggleBtn) dom.sidebarToggleBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        playDrawerReveal();
      } else if (dom.sidebar) {
        dom.sidebar.classList.remove('is-drawer-revealing');
      }
    }

    if (dom.sidebarToggleBtn) {
      dom.sidebarToggleBtn.addEventListener('click', () => {
        if (isMobile()) {
          setMobileOpen(!(dom.sidebar && dom.sidebar.classList.contains('is-open')));
        } else if (dom.triBody) {
          const collapsed = dom.triBody.classList.toggle('is-sidebar-collapsed');
          dom.sidebarToggleBtn.setAttribute('aria-expanded', String(!collapsed));
          if (!collapsed) {
            playDrawerReveal();
          } else if (dom.sidebar) {
            dom.sidebar.classList.remove('is-drawer-revealing');
          }
        }
      });
    }

    if (!isMobile() && dom.sidebar && !(dom.triBody && dom.triBody.classList.contains('is-sidebar-collapsed'))) {
      playDrawerReveal();
    }

    if (dom.sidebarBackdrop) {
      dom.sidebarBackdrop.addEventListener('click', () => setMobileOpen(false));
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        if (dom.workspaceRoot && dom.workspaceRoot.classList.contains('is-focus-mode')) {
          toggleFocusMode(false);
        }
      }
    });
  }

  function isSafeYouTubeUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
    try {
      const parsed = new URL(rawUrl.trim());
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  function fastValidateYouTubeUrl(rawInput) {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) {
      return { valid: false, error: 'Please paste a YouTube video link to generate study notes.' };
    }
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase();
      if (!ALLOWED_YT_HOSTS.has(host)) {
        return { valid: false, error: 'Only valid YouTube video URLs (youtube.com or youtu.be) are supported.' };
      }
      let videoId = '';
      if (host.includes('youtu.be')) {
        videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
      } else if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v') || '';
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') {
          videoId = parts[1] || '';
        }
      }
      if (!VIDEO_ID_RE.test(videoId)) {
        return { valid: false, error: 'Could not find a valid 11-character YouTube video ID in that link.' };
      }
      return { valid: true, videoId, canonicalUrl: `https://www.youtube.com/watch?v=${videoId}` };
    } catch {
      return { valid: false, error: 'Please enter a valid YouTube URL.' };
    }
  }

  function clearUrlError() {
    if (dom.urlError) dom.urlError.hidden = true;
    if (dom.urlErrorText) dom.urlErrorText.textContent = '';
    if (dom.retryBtn) dom.retryBtn.hidden = true;
    if (dom.inputGroup) dom.inputGroup.classList.remove('is-invalid');
    if (dom.serviceAlert) dom.serviceAlert.hidden = true;
    if (dom.serviceAlertTitle) dom.serviceAlertTitle.textContent = '';
    if (dom.serviceAlertText) dom.serviceAlertText.textContent = '';
    if (dom.serviceAlertMeta) {
      dom.serviceAlertMeta.textContent = '';
      dom.serviceAlertMeta.hidden = true;
    }
    if (dom.serviceRetryBtn) dom.serviceRetryBtn.hidden = true;
  }

  function showUrlError(msg, retryable = false) {
    clearUrlError();
    if (dom.urlErrorText) dom.urlErrorText.textContent = msg;
    if (dom.urlError) dom.urlError.hidden = false;
    if (dom.retryBtn) dom.retryBtn.hidden = !retryable;
    if (dom.inputGroup) dom.inputGroup.classList.add('is-invalid');
  }

  function formatNextAvailableTime(retryAfterSeconds) {
    if (!retryAfterSeconds || retryAfterSeconds <= 0) return '';
    const nextDate = new Date(Date.now() + retryAfterSeconds * 1000);
    const formatted = nextDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `Next available around ${formatted}`;
  }

  function showServiceError(title, msg, options = {}) {
    clearUrlError();
    if (!dom.serviceAlert) {
      showUrlError(msg, Boolean(options.retryable));
      return;
    }
    if (dom.serviceAlertTitle) dom.serviceAlertTitle.textContent = title || 'Unable to Generate Notes';
    if (dom.serviceAlertText) dom.serviceAlertText.textContent = msg;
    if (dom.serviceAlertMeta) {
      const metaText = options.retryAfterSeconds
        ? formatNextAvailableTime(options.retryAfterSeconds)
        : '';
      dom.serviceAlertMeta.textContent = metaText;
      dom.serviceAlertMeta.hidden = !metaText;
    }
    if (dom.serviceRetryBtn) dom.serviceRetryBtn.hidden = !options.retryable;
    dom.serviceAlert.hidden = false;
  }

  function formatResetShort(isoTimestamp) {
    if (!isoTimestamp) return '';
    const ms = new Date(isoTimestamp).getTime() - Date.now();
    if (!Number.isFinite(ms)) return '';
    if (ms <= 0) return 'shortly';
    const mins = Math.ceil(ms / 60000);
    if (mins < 60) return `in ~${mins} min`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `in ~${hrs} hr ${rem} min` : `in ~${hrs} hr`;
  }

  function renderQuotaPill(quota) {
    if (!quota) return;
    const hRem = typeof quota.hourlyRemaining === 'number' ? quota.hourlyRemaining : null;
    const hLim = typeof quota.hourlyLimit === 'number' ? quota.hourlyLimit : null;
    const dRem = typeof quota.dailyRemaining === 'number' ? quota.dailyRemaining : null;
    const dLim = typeof quota.dailyLimit === 'number' ? quota.dailyLimit : null;
    if (hRem === null || dRem === null || hLim === null || dLim === null) return;

    if (dom.quotaStatusPill) {
      let text = `${hRem}/${hLim} notes left this hour · ${dRem}/${dLim} notes left today`;
      if (hRem === 0 && quota.hourlyResetAt) {
        const w = formatResetShort(quota.hourlyResetAt);
        if (w) text += ` · Hourly resets ${w}`;
      } else if (dRem === 0 && quota.dailyResetAt) {
        const w = formatResetShort(quota.dailyResetAt);
        if (w) text += ` · Daily resets ${w}`;
      }
      dom.quotaStatusPill.textContent = text;
      dom.quotaStatusPill.classList.toggle('is-low', hRem <= 1 || dRem <= 2);
      dom.quotaStatusPill.hidden = false;
    }
    if (dom.triUserQuota) {
      dom.triUserQuota.textContent = `${dRem}/${dLim} notes left today`;
    }
    const noteEl = document.getElementById('gen-limit-info-text');
    if (noteEl) {
      noteEl.replaceChildren();
      const hStrong = document.createElement('strong');
      hStrong.textContent = `${hLim} notes per hour`;
      const dStrong = document.createElement('strong');
      dStrong.textContent = `${dLim} notes per day`;
      noteEl.append(
        document.createTextNode('You can generate up to '),
        hStrong,
        document.createTextNode(' and '),
        dStrong,
        document.createTextNode('. Your hourly limit resets every hour, while your daily limit resets once a day.')
      );
    }
  }

  async function refreshQuotaPill() {
    if (!window.LazyNotesCrypto || typeof window.LazyNotesCrypto.getGenerationQuota !== 'function') return;
    try {
      const res = await window.LazyNotesCrypto.getGenerationQuota();
      if (res && res.quota) renderQuotaPill(res.quota);
    } catch {
      if (dom.triUserQuota) dom.triUserQuota.textContent = '5/hr · 15/day quota';
    }
  }

  function startRetryCountdown(seconds) {
    if (state.retryCountdownTimer) {
      clearInterval(state.retryCountdownTimer);
      state.retryCountdownTimer = null;
    }
    if (!dom.generateBtn || !seconds || seconds <= 0) return;

    let remaining = Math.min(seconds, 600);
    const labelEl = dom.generateBtn.querySelector('.btn-label');
    dom.generateBtn.disabled = true;

    const tick = () => {
      if (remaining <= 0) {
        clearInterval(state.retryCountdownTimer);
        state.retryCountdownTimer = null;
        dom.generateBtn.disabled = false;
        if (labelEl) labelEl.textContent = 'Generate Notes';
        return;
      }
      if (labelEl) labelEl.textContent = `Wait ${remaining}s`;
      remaining -= 1;
    };
    tick();
    state.retryCountdownTimer = setInterval(tick, 1000);
  }

  let progressPctTimer = null;
  let currentProgressPct = 0;
  let targetProgressCeiling = 18;

  function applyProgressPercent(pct, stageText) {
    const clamped = Math.max(0, Math.min(100, pct));
    currentProgressPct = clamped;
    const displayPct = Math.round(clamped);
    const fill = document.getElementById('progress-fill');
    const bar = document.getElementById('progress-bar');
    const pctEl = document.getElementById('progress-percent');
    const stageEl = document.getElementById('progress-stage-label');
    if (fill) fill.style.width = `${clamped.toFixed(1)}%`;
    if (bar) bar.setAttribute('aria-valuenow', String(displayPct));
    if (pctEl) pctEl.textContent = `${displayPct}%`;
    if (stageEl && stageText) stageEl.textContent = stageText;
  }

  function clearProgressTimers() {
    state.progressTimers.forEach((id) => clearTimeout(id));
    state.progressTimers = [];
    if (progressPctTimer) {
      clearInterval(progressPctTimer);
      progressPctTimer = null;
    }
  }

  function startProgressTicker() {
    if (progressPctTimer) clearInterval(progressPctTimer);
    progressPctTimer = setInterval(() => {
      if (currentProgressPct >= targetProgressCeiling) return;
      const gap = targetProgressCeiling - currentProgressPct;
      const step = Math.max(0.35, Math.min(2.6, gap * 0.08));
      applyProgressPercent(Math.min(targetProgressCeiling, currentProgressPct + step));
    }, 220);
  }

  function setProcessingStage(activeStepIndex, title, subtitle) {
    if (dom.processingTitle && title) dom.processingTitle.textContent = title;
    if (dom.processingSubtitle && subtitle) dom.processingSubtitle.textContent = subtitle;

    dom.processingSteps.forEach((stepEl, idx) => {
      stepEl.classList.toggle('is-done', idx < activeStepIndex);
      stepEl.classList.toggle('is-active', idx === activeStepIndex);
    });

    if (activeStepIndex === 0) {
      targetProgressCeiling = 18;
      applyProgressPercent(Math.max(currentProgressPct, 6), 'Validating video...');
    } else if (activeStepIndex === 1) {
      targetProgressCeiling = 62;
      applyProgressPercent(Math.max(currentProgressPct, 22), 'Analyzing lecture...');
    } else if (activeStepIndex >= 2) {
      targetProgressCeiling = 92;
      applyProgressPercent(Math.max(currentProgressPct, 64), 'Structuring study notes...');
    }
  }

  function startProcessingUI() {
    clearProgressTimers();
    const genPane = document.getElementById('generator-pane');
    if (genPane) genPane.classList.add('is-processing');
    if (dom.processingSection) dom.processingSection.hidden = false;
    currentProgressPct = 0;
    targetProgressCeiling = 18;
    applyProgressPercent(4, 'Validating video...');
    setProcessingStage(0, 'Checking out your lecture...', 'Validating YouTube link and video availability.');
    startProgressTicker();
    if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function showBooSuccessCelebration() {
    if (!dom.booSuccessBanner) return;
    dom.booSuccessBanner.hidden = false;
    dom.booSuccessBanner.classList.remove('is-leaving');
    window.setTimeout(() => {
      if (!dom.booSuccessBanner) return;
      dom.booSuccessBanner.classList.add('is-leaving');
      window.setTimeout(() => {
        if (dom.booSuccessBanner) dom.booSuccessBanner.hidden = true;
      }, 260);
    }, 3800);
  }

  function stopProcessingUI() {
    clearProgressTimers();
    const genPane = document.getElementById('generator-pane');
    if (genPane) genPane.classList.remove('is-processing');
    if (dom.processingSection) dom.processingSection.hidden = true;
    currentProgressPct = 0;
  }

  function triggerSectionReveal(panelEl) {
    if (!panelEl) return;
    const targets = panelEl.querySelectorAll(
      'h3, .video-overview-text, .summary-text, .nb-chapter, .nb-formula-box, .concept-card, .definitions-list dt, .definitions-list dd, .takeaways-bullet-list li, .revision-list li, .timeline-row'
    );
    targets.forEach((el, idx) => {
      el.classList.remove('is-note-reveal');
      el.style.setProperty('--reveal-idx', String(Math.min(idx, 12)));
    });
    // Trigger reflow once so animation replays cleanly on tab switches or new generation
    void panelEl.offsetWidth;
    targets.forEach((el) => el.classList.add('is-note-reveal'));
  }

  function setActiveTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('[data-notes-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-notes-tab') === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    let activePanel = null;
    document.querySelectorAll('[data-tab-panel]').forEach((panel) => {
      const match = panel.getAttribute('data-tab-panel') === tabName;
      panel.hidden = !match;
      if (match) activePanel = panel;
    });
    const isTsTab = tabName === 'timestamps';
    if (dom.triStage) dom.triStage.classList.toggle('is-timestamps-stage', isTsTab);
    if (dom.outputSection) dom.outputSection.classList.toggle('is-timestamps-view', isTsTab);
    if (dom.notebookSurface) {
      dom.notebookSurface.scrollTop = 0;
      updateReadingProgress();
    }
    triggerSectionReveal(activePanel);
  }

  function updateReadingProgress() {
    if (!dom.notebookSurface || !dom.readingProgress) return;
    const maxScroll = dom.notebookSurface.scrollHeight - dom.notebookSurface.clientHeight;
    const ratio = maxScroll > 8 ? Math.min(1, Math.max(0, dom.notebookSurface.scrollTop / maxScroll)) : 0;
    dom.readingProgress.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }

  function flashCopyFeedback(btn, originalLabel) {
    if (!btn) return;
    const idle = originalLabel || btn.dataset.idleLabel || btn.textContent || 'Copy';
    btn.dataset.idleLabel = idle;
    btn.classList.add('is-copied');
    btn.textContent = '\u2713 Copied';
    window.setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.textContent = idle;
    }, 1800);
  }

  function copyPlainText(text, btn, toastMsg) {
    const clean = String(text || '').trim();
    if (!clean) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(clean)
        .then(() => {
          flashCopyFeedback(btn);
          if (toastMsg) showToast(toastMsg);
        })
        .catch(() => showToast('Copy blocked by browser permissions.'));
    }
  }

  function clearSearchHighlights(root) {
    if (!root) return;
    root.querySelectorAll('mark.nb-search-hit').forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    });
  }

  function applyInlineSearchHighlight(query) {
    if (!dom.notebookSurface) return;
    clearSearchHighlights(dom.notebookSurface);
    const trimmed = String(query || '').trim();
    if (!trimmed || trimmed.length < 2) {
      if (dom.searchCountBadge) {
        dom.searchCountBadge.textContent = '';
        dom.searchCountBadge.hidden = true;
      }
      return;
    }

    const lower = trimmed.toLowerCase();
    let totalHits = 0;
    const panels = dom.notebookSurface.querySelectorAll('[data-tab-panel]');
    panels.forEach((panel) => {
      const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          const p = node.parentElement;
          if (!p || p.closest('button, input, script, style, .no-print')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });

      const nodes = [];
      let n;
      while ((n = walker.nextNode())) nodes.push(n);

      nodes.forEach((textNode) => {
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
          mark.textContent = val.slice(pos, pos + trimmed.length);
          frag.appendChild(mark);
          totalHits += 1;
          idx = pos + trimmed.length;
        }
        if (idx < val.length) frag.appendChild(document.createTextNode(val.slice(idx)));
        if (textNode.parentNode) textNode.parentNode.replaceChild(frag, textNode);
      });
    });

    if (dom.searchCountBadge) {
      dom.searchCountBadge.textContent = totalHits > 0 ? `${totalHits} match${totalHits === 1 ? '' : 'es'}` : '0 matches';
      dom.searchCountBadge.hidden = false;
    }
  }

  /* ==================== Optional Inline YouTube Player (youtube-nocookie.com) ==================== */
  function ensureYouTubeApiLoaded() {
    if (window.YT && typeof window.YT.Player === 'function') {
      return Promise.resolve(window.YT);
    }
    if (state.inlinePlayer.apiPromise) {
      return state.inlinePlayer.apiPromise;
    }

    state.inlinePlayer.apiPromise = new Promise((resolve, reject) => {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prevReady === 'function') {
          try {
            prevReady();
          } catch {
            // ignore
          }
        }
        resolve(window.YT);
      };

      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
          state.inlinePlayer.apiPromise = null;
          reject(new Error('Unable to load YouTube IFrame Player API.'));
        };
        document.head.appendChild(script);
      }
    });

    return state.inlinePlayer.apiPromise;
  }

  function updateInlinePlayerLinks(seconds, formattedTime, youtubeUrl) {
    const safeUrl = isSafeYouTubeUrl(youtubeUrl) ? youtubeUrl : '#';
    state.inlinePlayer.activeSeconds = seconds;
    state.inlinePlayer.activeFormatted = formattedTime;
    state.inlinePlayer.activeUrl = safeUrl;

    if (dom.inlinePlayerActiveLabel) {
      dom.inlinePlayerActiveLabel.textContent = `Timestamp: ${formattedTime}`;
    }
    if (dom.inlinePlayerExternalLink) {
      dom.inlinePlayerExternalLink.href = safeUrl;
      dom.inlinePlayerExternalLink.textContent = `Open ${formattedTime} on YouTube \u2192`;
    }
    if (dom.inlinePlayerBlockedLink) {
      dom.inlinePlayerBlockedLink.href = safeUrl;
      dom.inlinePlayerBlockedLink.textContent = `Watch at ${formattedTime} on YouTube \u2192`;
    }
  }

  function showInlinePlayerBlocked(message) {
    state.inlinePlayer.isBlocked = true;
    state.inlinePlayer.isReady = false;
    if (dom.inlinePlayerPlaceholder) dom.inlinePlayerPlaceholder.hidden = true;
    if (dom.inlinePlayerStage) dom.inlinePlayerStage.hidden = true;
    if (dom.inlinePlayerBlocked) dom.inlinePlayerBlocked.hidden = false;
    if (dom.inlinePlayerBlockedMsg && message) {
      dom.inlinePlayerBlockedMsg.textContent = message;
    }
  }

  function resetInlinePlayer(meta) {
    if (state.inlinePlayer.instance && typeof state.inlinePlayer.instance.destroy === 'function') {
      try {
        state.inlinePlayer.instance.destroy();
      } catch {
        // ignore
      }
    }
    state.inlinePlayer.instance = null;
    state.inlinePlayer.isReady = false;
    state.inlinePlayer.isBlocked = false;
    state.inlinePlayer.pendingSeekSeconds = null;

    const videoId =
      window.LazyNotesTimestamps && typeof window.LazyNotesTimestamps.extractVideoId === 'function'
        ? window.LazyNotesTimestamps.extractVideoId((meta && (meta.videoId || meta.canonicalUrl)) || '')
        : '';
    state.inlinePlayer.videoId = videoId;

    if (dom.inlineYtMount) {
      dom.inlineYtMount.replaceChildren();
    }
    if (dom.inlinePlayerPlaceholder) dom.inlinePlayerPlaceholder.hidden = false;
    if (dom.inlinePlayerStage) dom.inlinePlayerStage.hidden = true;
    if (dom.inlinePlayerBlocked) dom.inlinePlayerBlocked.hidden = true;

    const thumb =
      meta && meta.thumbnailUrl && /^https:\/\//i.test(meta.thumbnailUrl)
        ? meta.thumbnailUrl
        : 'assets/images/fallback-thumb.svg';
    if (dom.inlinePlayerPoster) {
      dom.inlinePlayerPoster.src = thumb;
      dom.inlinePlayerPoster.onerror = () => {
        dom.inlinePlayerPoster.onerror = null;
        dom.inlinePlayerPoster.src = 'assets/images/fallback-thumb.svg';
      };
    }

    const baseUrl = meta && isSafeYouTubeUrl(meta.canonicalUrl) ? meta.canonicalUrl : '#';
    state.inlinePlayer.activeSeconds = 0;
    state.inlinePlayer.activeFormatted = '00:00';
    state.inlinePlayer.activeUrl = baseUrl;

    if (dom.inlinePlayerActiveLabel) {
      dom.inlinePlayerActiveLabel.textContent = 'Click a timestamp to play inline';
    }
    if (dom.inlinePlayerExternalLink) {
      dom.inlinePlayerExternalLink.href = baseUrl;
      dom.inlinePlayerExternalLink.textContent = 'Open on YouTube \u2192';
    }
    if (dom.inlinePlayerBlockedLink) {
      dom.inlinePlayerBlockedLink.href = baseUrl;
      dom.inlinePlayerBlockedLink.textContent = 'Watch on YouTube \u2192';
    }
  }

  async function mountOrSeekInlinePlayer(seconds, formattedTime, youtubeUrl) {
    const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    updateInlinePlayerLinks(safeSeconds, formattedTime, youtubeUrl);

    if (!state.inlinePlayer.videoId) {
      showInlinePlayerBlocked('Video identifier unavailable for inline playback.');
      return;
    }

    if (state.inlinePlayer.isBlocked) {
      return;
    }

    // Reuse existing player instance without reloading the iframe
    if (state.inlinePlayer.instance && state.inlinePlayer.isReady) {
      try {
        state.inlinePlayer.instance.seekTo(safeSeconds, true);
        if (typeof state.inlinePlayer.instance.playVideo === 'function') {
          state.inlinePlayer.instance.playVideo();
        }
      } catch {
        showInlinePlayerBlocked('Inline player could not seek. Open directly on YouTube below.');
      }
      return;
    }

    state.inlinePlayer.pendingSeekSeconds = safeSeconds;

    // Already initializing — wait for onReady to execute pendingSeekSeconds
    if (state.inlinePlayer.instance) {
      return;
    }

    if (dom.inlinePlayerPlaceholder) dom.inlinePlayerPlaceholder.hidden = true;
    if (dom.inlinePlayerStage) dom.inlinePlayerStage.hidden = false;
    if (dom.inlinePlayerBlocked) dom.inlinePlayerBlocked.hidden = true;

    try {
      const YT = await ensureYouTubeApiLoaded();
      if (!dom.inlineYtMount || !state.inlinePlayer.videoId) return;

      const hostTarget = document.createElement('div');
      dom.inlineYtMount.replaceChildren(hostTarget);

      const startSec =
        state.inlinePlayer.pendingSeekSeconds !== null
          ? state.inlinePlayer.pendingSeekSeconds
          : safeSeconds;

      state.inlinePlayer.instance = new YT.Player(hostTarget, {
        host: 'https://www.youtube-nocookie.com',
        videoId: state.inlinePlayer.videoId,
        playerVars: {
          start: startSec,
          autoplay: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin
        },
        events: {
          onReady: (event) => {
            state.inlinePlayer.isReady = true;
            const targetSec =
              state.inlinePlayer.pendingSeekSeconds !== null
                ? state.inlinePlayer.pendingSeekSeconds
                : startSec;
            state.inlinePlayer.pendingSeekSeconds = null;
            try {
              event.target.seekTo(targetSec, true);
              event.target.playVideo();
            } catch {
              // ignore autoplay restrictions
            }
          },
          onError: (event) => {
            const code = event && event.data;
            const msg =
              code === 101 || code === 150
                ? 'The video creator has disabled embedded playback for this video. Use the button below to jump directly to this timestamp on YouTube.'
                : 'Embedded playback is unavailable for this video. Use the button below to open it directly on YouTube.';
            showInlinePlayerBlocked(msg);
          }
        }
      });
    } catch {
      showInlinePlayerBlocked(
        'Could not load the inline YouTube player. Use the button below to open this timestamp directly on YouTube.'
      );
    }
  }

  function toggleFocusMode(forceState) {
    if (!dom.workspaceRoot) return;
    const next =
      typeof forceState === 'boolean'
        ? forceState
        : !dom.workspaceRoot.classList.contains('is-focus-mode');
    dom.workspaceRoot.classList.toggle('is-focus-mode', next);
    if (dom.focusModeBtn) {
      dom.focusModeBtn.setAttribute('aria-pressed', String(next));
      dom.focusModeBtn.textContent = next ? 'Exit Focus' : 'Focus Mode';
    }
  }

  function applySearchFilter(query) {
    const q = (query || '').trim().toLowerCase();
    state.searchQuery = q;

    // Filter topics, concepts, takeaways, and timestamps cleanly via textContent matching
    const filterSelectors = [
      '#topic-notes-list .topic-accordion',
      '#key-takeaways-list .concept-card',
      '#key-takeaways-bullets li',
      '#revision-list li',
      '#timestamps-list .timeline-row'
    ];

    filterSelectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((node) => {
        if (!q) {
          node.hidden = false;
        } else {
          const text = (node.textContent || '').toLowerCase();
          node.hidden = !text.includes(q);
        }
      });
    });
  }

  let closeBoo
  function syncBoo(saved) {
    closeBoo?.()
    closeBoo = null
    const root = document.getElementById('boo-launch')
    if (!root || !dom.notebookSurface || !window.mountLazyBoo) return
    if (!saved || !UUID_RE.test(state.activeSavedNoteId || '')) return
    closeBoo = window.mountLazyBoo({
      root, notebook: dom.notebookSurface, noteId: state.activeSavedNoteId,
      seek(seconds) {
        const ts = window.LazyNotesTimestamps.normalizeTimestampEntry({startSeconds:seconds}, state.currentBundle.meta)
        setActiveTab('timestamps')
        mountOrSeekInlinePlayer(ts.startSeconds, ts.formattedTime, ts.youtubeUrl)
      }
    })
  }
  window.addEventListener('pagehide', () => closeBoo?.())
  window.addEventListener('pageshow', event => {
    if (event.persisted) syncBoo(Boolean(state.activeSavedNoteId))
  })

  function updateSaveButtonState(saved) {
    syncBoo(saved)
    if (!dom.saveNoteBtn) return;
    dom.saveNoteBtn.textContent = saved ? '\u2713 Saved' : 'Save Note';
    dom.saveNoteBtn.classList.toggle('is-saved-badge', saved);
    dom.saveNoteBtn.disabled = saved;
  }

  function updateFavButtonState() {
    if (!dom.workspaceFavBtn) return;
    if (!state.activeSavedNoteId) {
      dom.workspaceFavBtn.hidden = true;
      return;
    }
    dom.workspaceFavBtn.hidden = false;
    dom.workspaceFavBtn.textContent = state.activeSavedFavourite ? '★ Favourited' : '☆ Favourite';
  }

  function renderNotesBundle(bundle, savedMeta = null) {
    if (!bundle || !bundle.meta || !bundle.notes) return;
    const { meta, notes } = bundle;

    state.currentBundle = bundle;
    state.activeSavedNoteId = savedMeta && savedMeta.id ? savedMeta.id : null;
    state.activeSavedFavourite = Boolean(savedMeta && savedMeta.isFavourite);
    syncNavGuard();

    if (dom.workspaceBackDashBtn) dom.workspaceBackDashBtn.hidden = !state.activeSavedNoteId;
    updateSaveButtonState(Boolean(state.activeSavedNoteId));
    updateFavButtonState();

    if (dom.printDate) {
      dom.printDate.textContent = new Date().toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    }
    if (dom.printSourceUrl) dom.printSourceUrl.textContent = meta.canonicalUrl || '';
    if (dom.readingTimeChip) dom.readingTimeChip.textContent = meta.readingTime || '~4 min read';
    if (dom.timeSavedChip) dom.timeSavedChip.textContent = meta.timeSaved || 'Time saved';

    if (dom.videoThumbnail) {
      const thumb = meta.thumbnailUrl && /^https:\/\//i.test(meta.thumbnailUrl)
        ? meta.thumbnailUrl
        : 'assets/images/fallback-thumb.svg';
      const heroBackdrop = document.getElementById('video-hero-backdrop');
      dom.videoThumbnail.src = thumb;
      dom.videoThumbnail.alt = meta.title ? `Thumbnail for ${meta.title}` : 'YouTube video thumbnail';
      if (heroBackdrop) {
        heroBackdrop.src = thumb;
      }
      dom.videoThumbnail.onerror = () => {
        dom.videoThumbnail.onerror = null;
        dom.videoThumbnail.src = 'assets/images/fallback-thumb.svg';
        if (heroBackdrop) {
          heroBackdrop.src = 'assets/images/fallback-thumb.svg';
        }
      };
    }

    if (dom.videoDuration) dom.videoDuration.textContent = meta.formattedDuration || '00:00';
    if (dom.videoChannel) dom.videoChannel.textContent = meta.channel || 'YouTube Creator';
    if (dom.outputVideoTitle) dom.outputVideoTitle.textContent = meta.title || 'Untitled Study Notes';
    if (dom.watchOriginalLink) {
      dom.watchOriginalLink.href = isSafeYouTubeUrl(meta.canonicalUrl) ? meta.canonicalUrl : '#';
    }
    if (dom.videoOverview) dom.videoOverview.textContent = notes.overview || '';
    if (dom.videoSummary) dom.videoSummary.textContent = notes.summary || '';

    // Detailed Notes: Student Notebook Sheet with Highlighted Formulas & Margin Callouts
    if (dom.topicNotesList && dom.notesTocPills) {
      dom.topicNotesList.replaceChildren();
      dom.notesTocPills.replaceChildren();
      dom.topicNotesList.classList.add('nb-sheet');

      const fmt = window.LazyNotesFormatter || null;

      (notes.topics || []).forEach((topic, idx) => {
        const topicId = `topic-section-${idx}`;

        // TOC jump pill
        const tocBtn = document.createElement('button');
        tocBtn.type = 'button';
        tocBtn.className = 'notes-toc-pill';
        tocBtn.textContent = `${idx + 1}. ${topic.heading || 'Topic'}`;
        tocBtn.addEventListener('click', () => {
          const target = document.getElementById(topicId);
          if (target) {
            target.open = true;
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
        dom.notesTocPills.appendChild(tocBtn);

        // Expandable student-notebook chapter section
        const details = document.createElement('details');
        details.className = 'topic-accordion nb-chapter';
        details.id = topicId;
        details.open = true;

        const summary = document.createElement('summary');
        const numBadge = document.createElement('span');
        numBadge.className = 'nb-chapter-num';
        numBadge.textContent = String(idx + 1);
        const titleSpan = document.createElement('span');
        titleSpan.className = 'nb-chapter-title';
        titleSpan.textContent = topic.heading || 'Topic';
        const chapterCopyBtn = document.createElement('button');
        chapterCopyBtn.type = 'button';
        chapterCopyBtn.className = 'nb-section-copy-btn nb-chapter-copy no-print';
        chapterCopyBtn.textContent = 'Copy';
        chapterCopyBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const lines = [
            `${idx + 1}. ${topic.heading || 'Topic'}`,
            topic.summary || '',
            ...(topic.bullets || []).map((b) => `- ${b}`),
            ...(topic.formulas || []).map((f) => `Formula: ${f}`),
            ...(topic.examples || []).map((ex) => `Example: ${ex}`),
            topic.callout ? `Key Note: ${topic.callout}` : ''
          ].filter(Boolean);
          copyPlainText(lines.join('\n'), chapterCopyBtn);
        });
        summary.append(numBadge, titleSpan);
        details.appendChild(summary);
        details.appendChild(chapterCopyBtn);

        const body = document.createElement('div');
        body.className = 'topic-accordion-body nb-chapter-body';

        if (topic.summary) {
          const p = document.createElement('p');
          p.className = 'topic-summary nb-summary';
          if (fmt) {
            fmt.appendRichStudyText(p, topic.summary);
          } else {
            p.textContent = topic.summary;
          }
          body.appendChild(p);
        }

        if (Array.isArray(topic.bullets) && topic.bullets.length > 0) {
          let currentUl = null;
          const flushList = () => {
            if (currentUl) {
              body.appendChild(currentUl);
              currentUl = null;
            }
          };

          topic.bullets.forEach((rawBullet) => {
            const text = String(rawBullet || '').trim();
            if (!text) return;

            if (fmt && fmt.isFormulaLine(text)) {
              flushList();
              body.appendChild(fmt.createFormulaBox(text));
              return;
            }

            if (!currentUl) {
              currentUl = document.createElement('ul');
              currentUl.className = 'topic-bullets nb-bullet-list';
            }
            const li = document.createElement('li');
            if (fmt) {
              fmt.appendRichStudyText(li, text, { highlightLeadTerm: true });
            } else {
              li.textContent = text;
            }
            currentUl.appendChild(li);
          });
          flushList();
        }

        if (Array.isArray(topic.formulas) && topic.formulas.length > 0) {
          topic.formulas.forEach((rawFormula) => {
            const fText = String(rawFormula || '').trim();
            if (!fText) return;
            if (fmt) {
              body.appendChild(fmt.createFormulaBox(fText));
            } else {
              const box = document.createElement('div');
              box.className = 'nb-formula-box';
              box.textContent = fText;
              body.appendChild(box);
            }
          });
        }

        if (Array.isArray(topic.examples) && topic.examples.length > 0) {
          topic.examples.forEach((rawEx) => {
            const exText = String(rawEx || '').trim();
            if (!exText) return;
            const exBox = document.createElement('div');
            exBox.className = 'nb-example-box';
            const badge = document.createElement('span');
            badge.className = 'nb-example-badge';
            badge.textContent = 'EXAMPLE';
            const content = document.createElement('div');
            content.className = 'nb-example-text';
            if (fmt) {
              fmt.appendRichStudyText(content, exText, { highlightLeadTerm: true });
            } else {
              content.textContent = exText;
            }
            exBox.append(badge, content);
            body.appendChild(exBox);
          });
        }

        if (topic.callout) {
          const calloutText = String(topic.callout).trim();
          if (fmt && fmt.isFormulaLine(calloutText)) {
            body.appendChild(fmt.createFormulaBox(calloutText));
          } else {
            const callout = document.createElement('div');
            callout.className = 'topic-callout nb-margin-note';
            const label = document.createElement('span');
            label.className = 'nb-margin-label';
            label.textContent = 'Key Note';
            const content = document.createElement('span');
            content.className = 'nb-margin-text';
            if (fmt) {
              fmt.appendRichStudyText(content, calloutText);
            } else {
              content.textContent = calloutText;
            }
            callout.append(label, content);
            body.appendChild(callout);
          }
        }

        details.appendChild(body);
        dom.topicNotesList.appendChild(details);
      });
    }

    // Definitions & Core Concepts (Student Notebook + Formula Highlighting)
    if (dom.definitionsCard && dom.definitionsList) {
      dom.definitionsList.replaceChildren();
      const defs = Array.isArray(notes.definitions) ? notes.definitions : [];
      dom.definitionsCard.hidden = defs.length === 0;
      const fmt = window.LazyNotesFormatter || null;
      defs.forEach((d) => {
        const dt = document.createElement('dt');
        dt.className = 'nb-def-term';
        dt.textContent = d.term || '';
        const dd = document.createElement('dd');
        dd.className = 'nb-def-desc';
        const defText = String(d.definition || '').trim();
        if (fmt && fmt.isFormulaLine(defText)) {
          dd.appendChild(fmt.createFormulaBox(defText));
        } else if (fmt) {
          fmt.appendRichStudyText(dd, defText);
        } else {
          dd.textContent = defText;
        }
        dom.definitionsList.append(dt, dd);
      });
    }

    if (dom.keyTakeawaysList) {
      dom.keyTakeawaysList.replaceChildren();
      const fmt = window.LazyNotesFormatter || null;
      (notes.coreConcepts || []).forEach((c, idx) => {
        const card = document.createElement('div');
        card.className = 'concept-card nb-concept-item';

        const head = document.createElement('div');
        head.className = 'nb-concept-head';
        const badge = document.createElement('span');
        badge.className = 'nb-chapter-num';
        badge.textContent = String(idx + 1);
        const title = document.createElement('h4');
        title.className = 'nb-concept-title';
        title.textContent = c.concept || '';
        head.append(badge, title);
        card.appendChild(head);

        const expText = String(c.explanation || '').trim();
        if (fmt && fmt.isFormulaLine(expText)) {
          card.appendChild(fmt.createFormulaBox(expText));
        } else {
          const desc = document.createElement('p');
          desc.className = 'nb-concept-body';
          if (fmt) {
            fmt.appendRichStudyText(desc, expText, { highlightLeadTerm: true });
          } else {
            desc.textContent = expText;
          }
          card.appendChild(desc);
        }

        dom.keyTakeawaysList.appendChild(card);
      });
    }

    if (dom.keyTakeawaysBullets) {
      dom.keyTakeawaysBullets.replaceChildren();
      const fmt = window.LazyNotesFormatter || null;
      (notes.keyTakeaways || []).forEach((item) => {
        const text = String(item || '').trim();
        if (!text) return;
        const li = document.createElement('li');
        if (fmt && fmt.isFormulaLine(text)) {
          li.className = 'nb-formula-li';
          li.appendChild(fmt.createFormulaBox(text));
        } else if (fmt) {
          fmt.appendRichStudyText(li, text, { highlightLeadTerm: true });
        } else {
          li.textContent = text;
        }
        dom.keyTakeawaysBullets.appendChild(li);
      });
    }

    if (dom.revisionCard && dom.revisionList) {
      dom.revisionList.replaceChildren();
      const rev = Array.isArray(notes.quickRevisionPoints) ? notes.quickRevisionPoints : [];
      dom.revisionCard.hidden = rev.length === 0;
      const fmt = window.LazyNotesFormatter || null;
      rev.forEach((pt) => {
        const text = String(pt || '').trim();
        if (!text) return;
        const li = document.createElement('li');
        if (fmt && fmt.isFormulaLine(text)) {
          li.className = 'nb-formula-li';
          li.appendChild(fmt.createFormulaBox(text));
        } else if (fmt) {
          fmt.appendRichStudyText(li, text, { highlightLeadTerm: true });
        } else {
          li.textContent = text;
        }
        dom.revisionList.appendChild(li);
      });
    }

    // Vertical Monochromatic Timeline for Timestamps + Inline Player Sync
    resetInlinePlayer(meta);
    if (dom.timestampsList) {
      dom.timestampsList.replaceChildren();
      const timestamps = Array.isArray(notes.importantTimestamps) ? notes.importantTimestamps : [];
      if (timestamps.length === 0) {
        const p = document.createElement('p');
        p.className = 'text-muted';
        p.textContent = 'No grounded timestamps available for this video.';
        dom.timestampsList.appendChild(p);
      } else {
        timestamps.forEach((ts) => {
          const synced =
            window.LazyNotesTimestamps &&
            typeof window.LazyNotesTimestamps.normalizeTimestampEntry === 'function'
              ? window.LazyNotesTimestamps.normalizeTimestampEntry(ts, meta)
              : {
                  startSeconds: Math.max(0, Math.floor(ts.startSeconds || 0)),
                  formattedTime: ts.formattedTime || '00:00',
                  youtubeUrl: isSafeYouTubeUrl(ts.youtubeUrl) ? ts.youtubeUrl : '#'
                };

          const row = document.createElement('div');
          row.className = 'timeline-row';

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'timeline-item';
          btn.dataset.timestampSeconds = String(synced.startSeconds);
          btn.title = `Play inline at ${synced.formattedTime} (${synced.startSeconds}s)`;
          btn.addEventListener('click', () => {
            dom.timestampsList.querySelectorAll('.timeline-item.is-active-timestamp').forEach((el) => {
              el.classList.remove('is-active-timestamp');
              el.removeAttribute('aria-current');
            });
            btn.classList.add('is-active-timestamp');
            btn.setAttribute('aria-current', 'true');
            mountOrSeekInlinePlayer(synced.startSeconds, synced.formattedTime, synced.youtubeUrl);
          });

          const badge = document.createElement('span');
          badge.className = 'timeline-badge';
          badge.textContent = synced.formattedTime;

          const body = document.createElement('div');
          const topicEl = document.createElement('strong');
          topicEl.style.display = 'block';
          topicEl.textContent = ts.topic || 'Key Moment';

          const descEl = document.createElement('p');
          descEl.style.margin = '0.2rem 0 0';
          descEl.style.fontSize = '0.86rem';
          descEl.style.color = 'var(--text-secondary)';
          descEl.textContent = ts.description || ts.importanceReason || '';

          body.append(topicEl, descEl);
          btn.append(badge, body);

          const extLink = document.createElement('a');
          extLink.className = 'timeline-external-link';
          extLink.href = isSafeYouTubeUrl(synced.youtubeUrl) ? synced.youtubeUrl : '#';
          extLink.target = '_blank';
          extLink.rel = 'noopener noreferrer';
          extLink.setAttribute('aria-label', `Open ${synced.formattedTime} directly on YouTube`);
          extLink.title = `Open ${synced.formattedTime} on YouTube`;
          extLink.textContent = '\u2197';

          row.append(btn, extLink);
          dom.timestampsList.appendChild(row);
        });
      }
    }

    if (dom.inlineSearchInput) {
      dom.inlineSearchInput.value = '';
      applyInlineSearchHighlight('');
    }
    setActiveTab('summary');

    if (dom.triStage) dom.triStage.classList.add('has-notes');
    if (dom.generatorPane) dom.generatorPane.hidden = true;
    if (dom.outputSection) {
      dom.outputSection.hidden = false;
      dom.outputSection.classList.remove('is-notes-entering');
      void dom.outputSection.offsetWidth;
      dom.outputSection.classList.add('is-notes-entering');
    }
  }

  async function handleGenerateSubmit(urlOverride) {
    if (state.isProcessing) return;
    clearUrlError();

    const rawUrl = typeof urlOverride === 'string' ? urlOverride : (dom.urlInput ? dom.urlInput.value : '');
    const precheck = fastValidateYouTubeUrl(rawUrl);
    if (!precheck.valid) {
      showUrlError(precheck.error, false);
      return;
    }

    state.lastSubmittedUrl = precheck.canonicalUrl;
    state.isProcessing = true;
    syncNavGuard();
    const reqId = ++state.activeRequestId;

    if (dom.generateBtn) dom.generateBtn.disabled = true;
    startProcessingUI();

    try {
      const remoteValidation = await window.LazyNotesBackend.validateYouTubeUrlRemote(
        precheck.canonicalUrl
      );
      if (reqId !== state.activeRequestId) return;

      if (!remoteValidation || !remoteValidation.valid) {
        stopProcessingUI();
        showUrlError(
          (remoteValidation && remoteValidation.error) || 'Invalid YouTube URL.',
          Boolean(remoteValidation && remoteValidation.retryable)
        );
        return;
      }

      setProcessingStage(
        1,
        'Doing the hard work for you.',
        "Listening so you don't have to — building structured study notes."
      );

      // Provide meaningful progress feedback for longer lectures (up to 3 hours)
      clearProgressTimers();
      startProgressTicker();
      state.progressTimers.push(
        setTimeout(() => {
          if (reqId !== state.activeRequestId || !state.isProcessing) return;
          setProcessingStage(
            1,
            'Covering the full lecture...',
            'Longer videos are analyzed in sections so nothing gets skipped.'
          );
        }, 16000),
        setTimeout(() => {
          if (reqId !== state.activeRequestId || !state.isProcessing) return;
          setProcessingStage(
            2,
            'Synthesizing chapters & timestamps...',
            'Merging all sections and grounding timestamps to the original video.'
          );
        }, 34000)
      );

      const data = await window.LazyNotesBackend.generateStudyNotes(
        remoteValidation.canonicalUrl || precheck.canonicalUrl
      );
      if (reqId !== state.activeRequestId) return;

      setProcessingStage(2, 'Finding the important bits.', 'Grounding timestamps and formatting your notebook.');
      applyProgressPercent(100, 'Done!');
      // Brief pause so users actually see the bar reach 100% before revealing the notebook
      await new Promise((resolve) => setTimeout(resolve, 380));
      if (reqId !== state.activeRequestId) return;
      stopProcessingUI();
      if (data && data.quota) renderQuotaPill(data.quota);
      renderNotesBundle({ meta: data.meta, notes: data.notes }, null);
      showBooSuccessCelebration();
    } catch (err) {
      if (reqId !== state.activeRequestId) return;
      stopProcessingUI();
      if (err && err.quota) renderQuotaPill(err.quota);
      if (err && err.retryAfterSeconds) startRetryCountdown(err.retryAfterSeconds);
      if (err && err.requiresAuth) {
        window.location.replace('auth.html?next=generate.html#login');
        return;
      }
      const isRawJsError =
        err instanceof TypeError ||
        err instanceof ReferenceError ||
        err instanceof SyntaxError ||
        (err && typeof err.message === 'string' && /is not a function|cannot read propert/i.test(err.message));
      if (isRawJsError) {
        console.error('[LazyNotes] Unexpected frontend error during note generation:', err);
      }
      const friendlyMessage =
        !isRawJsError && err && typeof err.message === 'string' && err.message.trim()
          ? err.message.trim()
          : 'Could not generate study notes right now. Please try again in a moment.';
      const errCode = err && typeof err.code === 'string' ? err.code : '';
      const isUrlProblem = errCode === 'INVALID_URL' || errCode === 'VIDEO_TOO_LONG';

      if (isUrlProblem) {
        const displayMsg =
          errCode === 'VIDEO_TOO_LONG'
            ? (err && err.message) || 'This video is a little too long! Please choose a video under or equal to 3 hours.'
            : friendlyMessage;
        showUrlError(displayMsg, false);
        if (errCode === 'VIDEO_TOO_LONG' && typeof window.LazyNotesShowToast === 'function') {
          window.LazyNotesShowToast(displayMsg, {
            variant: 'error',
            mascotSrc: 'assets/images/boo-confused.png',
            durationMs: 6000
          });
        }
      } else {
        let alertTitle = 'Generation Unavailable';
        if (errCode === 'TRANSCRIPT_UNAVAILABLE') alertTitle = 'Transcript Unavailable';
        else if (errCode === 'AI_HIGH_DEMAND' || errCode === 'AI_TIMEOUT') alertTitle = 'AI Service Busy';
        else if (errCode === 'AI_QUOTA_EXHAUSTED' || errCode === 'AI_RATE_LIMITED') alertTitle = 'AI Quota Limit';
        else if (errCode === 'RATE_LIMITED' || errCode === 'CONCURRENT_REQUEST') alertTitle = 'Usage Limit Reached';
        else if (errCode === 'NETWORK_ERROR') alertTitle = 'Connection Issue';

        showServiceError(alertTitle, friendlyMessage, {
          retryable: Boolean(!err || err.retryable !== false),
          retryAfterSeconds: err && err.retryAfterSeconds ? err.retryAfterSeconds : 0
        });
      }
    } finally {
      if (reqId === state.activeRequestId) {
        state.isProcessing = false;
        syncNavGuard();
        if (dom.generateBtn && !state.retryCountdownTimer) {
          dom.generateBtn.disabled = false;
        }
      }
    }
  }

  async function handleSaveNote() {
    if (!state.currentBundle || state.activeSavedNoteId || !dom.saveNoteBtn) return;

    dom.saveNoteBtn.disabled = true;
    dom.saveNoteBtn.textContent = 'Saving...';
    try {
      const res = await window.LazyNotesCrypto.saveEncryptedNote(state.currentBundle, {
        isFavourite: false
      });
      state.activeSavedNoteId = res && res.note && res.note.id ? res.note.id : 'saved';
      state.activeSavedFavourite = false;
      syncNavGuard();
      updateSaveButtonState(true);
      updateFavButtonState();
      if (dom.workspaceBackDashBtn) dom.workspaceBackDashBtn.hidden = false;
      showToast('Notes encrypted and saved to My Notes.', 'success');
    } catch (err) {
      updateSaveButtonState(false);
      showToast((err && err.message) || 'Failed to save encrypted notes.');
    }
  }

  async function handleToggleFavourite() {
    if (!state.activeSavedNoteId || !dom.workspaceFavBtn) return;
    const prevVal = Boolean(state.activeSavedFavourite);
    const nextVal = !prevVal;

    // Optimistic instant UI update (roll back cleanly if backend fails)
    state.activeSavedFavourite = nextVal;
    updateFavButtonState();
    showToast(nextVal ? 'Added to Favourites.' : 'Removed from Favourites.');
    dom.workspaceFavBtn.disabled = true;

    try {
      await window.LazyNotesCrypto.toggleFavouriteNote(state.activeSavedNoteId, nextVal);
    } catch (err) {
      state.activeSavedFavourite = prevVal;
      updateFavButtonState();
      showToast((err && err.message) || 'Could not update favourite status.');
    } finally {
      dom.workspaceFavBtn.disabled = false;
    }
  }

  function handleCopyNotes() {
    if (!state.currentBundle) return;
    const { meta, notes } = state.currentBundle;
    const lines = [
      `# ${meta.title || 'Study Notes'}`,
      `Channel: ${meta.channel || ''}`,
      `Source: ${meta.canonicalUrl || ''}`,
      '',
      '## Overview',
      notes.overview || '',
      '',
      '## Summary',
      notes.summary || '',
      '',
      '## Detailed Notes'
    ];
    (notes.topics || []).forEach((t, i) => {
      lines.push(`\n### ${i + 1}. ${t.heading || ''}`);
      if (t.summary) lines.push(t.summary);
      (t.bullets || []).forEach((b) => lines.push(`- ${b}`));
    });
    if (Array.isArray(notes.keyTakeaways) && notes.keyTakeaways.length > 0) {
      lines.push('\n## Key Takeaways');
      notes.keyTakeaways.forEach((k) => lines.push(`- ${k}`));
    }

    navigator.clipboard
      .writeText(lines.join('\n'))
      .then(() => showToast('Study notes copied to clipboard.'))
      .catch(() => showToast('Unable to copy notes automatically.'));
  }

  function handleDownloadPdf() {
    if (!state.currentBundle) return;
    if (window.LazyNotesPDF && typeof window.LazyNotesPDF.downloadStudyNotesPDF === 'function') {
      try {
        window.LazyNotesPDF.downloadStudyNotesPDF(state.currentBundle);
      } catch (err) {
        showToast((err && err.message) || 'Could not start PDF export.');
      }
    } else {
      window.print();
    }
  }

  async function loadSavedNoteFromQueryIfPresent() {
    try {
      const params = new URLSearchParams(window.location.search);
      const noteId = (params.get('noteId') || '').trim();
      if (!noteId || !UUID_RE.test(noteId)) return;

      const res = await window.LazyNotesCrypto.getDecryptedNote(noteId);
      if (res && res.note && res.note.meta && res.note.notes) {
        renderNotesBundle(
          { meta: res.note.meta, notes: res.note.notes },
          { id: res.note.id, isFavourite: Boolean(res.note.isFavourite) }
        );
      }
    } catch (err) {
      showToast((err && err.message) || 'Could not open the requested study note.');
    }
  }

  function bindEvents() {
    if (dom.form) {
      dom.form.addEventListener('submit', (e) => {
        e.preventDefault();
        handleGenerateSubmit();
      });
    }

    if (dom.pasteUrlBtn && dom.urlInput) {
      dom.pasteUrlBtn.addEventListener('click', async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text && text.trim()) {
            dom.urlInput.value = text.trim();
            if (dom.clearUrlBtn) dom.clearUrlBtn.hidden = false;
            clearUrlError();
            dom.urlInput.focus();
          }
        } catch {
          showToast('Clipboard access blocked. Paste directly using Ctrl+V.');
        }
      });
    }

    if (dom.urlInput && dom.clearUrlBtn) {
      dom.urlInput.addEventListener('input', () => {
        clearUrlError();
        dom.clearUrlBtn.hidden = !dom.urlInput.value.trim();
      });
      dom.clearUrlBtn.addEventListener('click', () => {
        dom.urlInput.value = '';
        dom.clearUrlBtn.hidden = true;
        clearUrlError();
        dom.urlInput.focus();
      });
    }

    if (dom.retryBtn) {
      dom.retryBtn.addEventListener('click', () => handleGenerateSubmit(state.lastSubmittedUrl));
    }

    if (dom.serviceRetryBtn) {
      dom.serviceRetryBtn.addEventListener('click', () => {
        if (state.lastSubmittedUrl) handleGenerateSubmit(state.lastSubmittedUrl);
        else if (dom.urlInput && dom.urlInput.value.trim()) handleGenerateSubmit(dom.urlInput.value);
      });
    }

    dom.samplePills.forEach((pill) => {
      pill.addEventListener('click', () => {
        const url = pill.getAttribute('data-url') || '';
        if (dom.urlInput) {
          dom.urlInput.value = url;
          if (dom.clearUrlBtn) dom.clearUrlBtn.hidden = !url;
        }
        clearUrlError();
      });
    });

    if (dom.cancelProcessingBtn) {
      dom.cancelProcessingBtn.addEventListener('click', () => {
        state.activeRequestId += 1;
        state.isProcessing = false;
        syncNavGuard();
        stopProcessingUI();
        if (dom.generateBtn && !state.retryCountdownTimer) dom.generateBtn.disabled = false;
        showToast('Note generation cancelled.');
      });
    }

    // Floating Tab Bar
    document.querySelectorAll('[data-notes-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveTab(btn.getAttribute('data-notes-tab') || 'summary');
      });
    });

    // Reading Controls
    if (dom.focusModeBtn) {
      dom.focusModeBtn.addEventListener('click', () => toggleFocusMode());
    }
    if (dom.notesSearchInput) {
      dom.notesSearchInput.addEventListener('input', () => {
        applySearchFilter(dom.notesSearchInput.value);
      });
    }
    if (dom.expandAllBtn) {
      dom.expandAllBtn.addEventListener('click', () => {
        document.querySelectorAll('#topic-notes-list .topic-accordion').forEach((d) => {
          d.open = true;
        });
      });
    }
    if (dom.collapseAllBtn) {
      dom.collapseAllBtn.addEventListener('click', () => {
        document.querySelectorAll('#topic-notes-list .topic-accordion').forEach((d) => {
          d.open = false;
        });
      });
    }
    if (dom.notebookSurface) {
      dom.notebookSurface.addEventListener('scroll', updateReadingProgress, { passive: true });
    }
    if (dom.inlineSearchInput) {
      dom.inlineSearchInput.addEventListener('input', () => {
        applyInlineSearchHighlight(dom.inlineSearchInput.value);
      });
    }
    if (dom.copySummaryBtn) {
      dom.copySummaryBtn.addEventListener('click', () => {
        if (!state.currentBundle || !state.currentBundle.notes) return;
        const n = state.currentBundle.notes;
        const text = [n.overview || '', '', n.summary || ''].filter(Boolean).join('\n');
        copyPlainText(text, dom.copySummaryBtn);
      });
    }
    document.querySelectorAll('[data-font-size-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const size = btn.getAttribute('data-font-size-btn') || 'md';
        if (dom.notebookSurface) dom.notebookSurface.setAttribute('data-font-size', size);
        document.querySelectorAll('[data-font-size-btn]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
      });
    });

    if (dom.saveNoteBtn) dom.saveNoteBtn.addEventListener('click', handleSaveNote);
    if (dom.workspaceFavBtn) dom.workspaceFavBtn.addEventListener('click', handleToggleFavourite);
    if (dom.copyNotesBtn) dom.copyNotesBtn.addEventListener('click', handleCopyNotes);
    if (dom.toolbarPdfBtn) dom.toolbarPdfBtn.addEventListener('click', handleDownloadPdf);
    if (dom.downloadPdfBtn) dom.downloadPdfBtn.addEventListener('click', handleDownloadPdf);

    if (dom.toggleTimestampsStripBtn && dom.timestampsSplitLayout) {
      dom.toggleTimestampsStripBtn.addEventListener('click', () => {
        const hidden = dom.timestampsSplitLayout.classList.toggle('is-timestamps-hidden');
        dom.toggleTimestampsStripBtn.setAttribute('aria-expanded', String(!hidden));
        dom.toggleTimestampsStripBtn.textContent = hidden ? 'Show Timestamps' : 'Hide Timestamps';
        if (dom.timestampsStripWrap) {
          dom.timestampsStripWrap.setAttribute('aria-hidden', String(hidden));
        }
      });
    }

    if (dom.inlinePlayerLoadBtn) {
      dom.inlinePlayerLoadBtn.addEventListener('click', () => {
        mountOrSeekInlinePlayer(
          state.inlinePlayer.activeSeconds || 0,
          state.inlinePlayer.activeFormatted || '00:00',
          state.inlinePlayer.activeUrl || '#'
        );
      });
    }

    if (dom.newVideoBtn) {
      dom.newVideoBtn.addEventListener('click', async () => {
        if (hasUnsavedNotes()) {
          if (window.LazyNotesNavGuard && typeof window.LazyNotesNavGuard.confirm === 'function') {
            const discard = await window.LazyNotesNavGuard.confirm({
              title: 'Discard unsaved notes?',
              description: 'You have generated notes that haven’t been saved to My Notes yet. Starting a new video will discard them.',
              stayLabel: 'Stay here',
              leaveLabel: 'Discard & continue'
            });
            if (!discard) return;
          }
        }
        resetInlinePlayer(null);
        syncBoo(false)
        state.currentBundle = null;
        state.activeSavedNoteId = null;
        syncNavGuard();
        toggleFocusMode(false);
        if (dom.outputSection) dom.outputSection.hidden = true;
        if (dom.triStage) dom.triStage.classList.remove('has-notes');
        if (dom.generatorPane) dom.generatorPane.hidden = false;
        if (dom.urlInput) {
          dom.urlInput.value = '';
          dom.urlInput.focus();
        }
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, '', 'generate.html');
        }
      });
    }
  }

  async function init() {
    const snapshot = await window.LazyNotesRouter.requireAuth();
    if (!snapshot) return;

    window.LazyNotesShell.mount({
      activePage: 'generate',
      pageTitle: 'Generate Notes',
      snapshot
    });

    renderSidebarProfile(snapshot);
    bindSidebarCollapse();
    bindEvents();
    refreshQuotaPill();
    await loadSavedNoteFromQueryIfPresent();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
