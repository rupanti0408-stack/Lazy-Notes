/**
 * Lazy Notes — Authenticated Dashboard Overview Controller (`dashboard.html`)
 *
 * Powers personalized greeting, Lazy Boo micro-interactions, compact 5-stat
 * panel with separate animated hourly & daily circular quota rings, Continue
 * Studying preview, and Recent Notebooks grid/list with Favourite toggle and
 * origin-aware action menu. Strictly zero `innerHTML` and zero web storage.
 */

(() => {
  'use strict';

  const QUOTA_RING_CIRCUMFERENCE = 100.53;
  const BOO_ASSETS = {
    idle: 'assets/images/ghost-about.png',
    happy: 'assets/images/boo-thumbs-up.png',
    sleepy: 'assets/images/boo-sleepy.png',
    confused: 'assets/images/boo-confused.png'
  };

  let state = {
    notes: [],
    viewMode: 'grid',
    favCount: 0,
    quotaExhausted: false
  };

  function showToast(msg) {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg);
    }
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(d);
  }

  function getSafeThumbnail(note) {
    const meta = (note && note.meta) || {};
    if (typeof meta.thumbnailUrl === 'string' && /^https:\/\//i.test(meta.thumbnailUrl)) {
      return meta.thumbnailUrl;
    }
    if (typeof meta.videoId === 'string' && /^[a-zA-Z0-9_-]{6,20}$/.test(meta.videoId)) {
      return `https://img.youtube.com/vi/${meta.videoId}/hqdefault.jpg`;
    }
    return 'assets/images/fallback-thumb.svg';
  }

  function setBooState(mode) {
    const stage = document.getElementById('dash-boo-stage');
    const img = document.getElementById('dash-boo-img');
    if (!stage || !img) return;

    stage.classList.remove('is-focus', 'is-bounce', 'is-generating');
    const src =
      mode === 'working'
        ? BOO_ASSETS.working
        : mode === 'happy' || mode === 'bounce'
          ? BOO_ASSETS.happy
          : mode === 'sleepy' || mode === 'resting'
            ? BOO_ASSETS.sleepy
            : mode === 'error'
              ? BOO_ASSETS.confused
              : BOO_ASSETS.idle;

    if (!img.getAttribute('src')?.endsWith(src)) {
      img.setAttribute('src', src);
    }
    if (mode === 'focus') stage.classList.add('is-focus');
    else if (mode === 'bounce' || mode === 'happy') {
      void stage.offsetWidth;
      stage.classList.add('is-bounce');
    } else if (mode === 'working') stage.classList.add('is-generating');
  }

  function animateCounter(el, targetVal) {
    if (!el || typeof targetVal !== 'number' || !Number.isFinite(targetVal)) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || targetVal === 0) {
      el.textContent = String(targetVal);
      return;
    }
    const duration = 520;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(targetVal * eased));
      if (p < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  }

  function formatResetRemaining(isoTimestamp) {
    if (!isoTimestamp) return '';
    const resetMs = new Date(isoTimestamp).getTime();
    if (!Number.isFinite(resetMs)) return '';
    const diffMs = resetMs - Date.now();
    if (diffMs <= 0) return 'shortly';
    const totalMins = Math.ceil(diffMs / 60000);
    if (totalMins < 60) return `in ~${totalMins} min`;
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `in ~${hrs} hr ${mins} min` : `in ~${hrs} hr`;
  }

  function renderLimitInfoMessage(hLim, dLim, hRem, dRem, hResetAt, dResetAt) {
    const infoEl = document.getElementById('dash-limit-info-text');
    const hTip = document.getElementById('dash-hourly-tooltip');
    const dTip = document.getElementById('dash-daily-tooltip');

    if (hTip && hLim !== null) {
      let msg = `You can generate up to ${hLim} notes per hour.`;
      if (hRem === 0) {
        const wait = formatResetRemaining(hResetAt);
        if (wait) msg += ` Resets ${wait}.`;
      }
      hTip.textContent = msg;
    }

    if (dTip && dLim !== null) {
      let msg = `You can generate up to ${dLim} notes per day.`;
      if (dRem === 0) {
        const wait = formatResetRemaining(dResetAt);
        if (wait) msg += ` Resets ${wait}.`;
      }
      dTip.textContent = msg;
    }

    if (!infoEl || hLim === null || dLim === null) return;
    infoEl.replaceChildren();
    const hStrong = document.createElement('strong');
    hStrong.textContent = `${hLim} notes per hour`;
    const dStrong = document.createElement('strong');
    dStrong.textContent = `${dLim} notes per day`;
    infoEl.append(
      document.createTextNode('You can generate up to '),
      hStrong,
      document.createTextNode(' and '),
      dStrong,
      document.createTextNode('. Your hourly limit resets every hour, while your daily limit resets once a day.')
    );

    if (hRem === 0) {
      const wait = formatResetRemaining(hResetAt);
      if (wait) {
        const span = document.createElement('strong');
        span.textContent = ` Hourly limit resets ${wait}.`;
        infoEl.appendChild(span);
      }
    }
    if (dRem === 0) {
      const wait = formatResetRemaining(dResetAt);
      if (wait) {
        const span = document.createElement('strong');
        span.textContent = ` Daily limit resets ${wait}.`;
        infoEl.appendChild(span);
      }
    }
  }

  function bindInfoTooltips() {
    const wraps = Array.from(document.querySelectorAll('.ln-info-wrap'));
    if (!wraps.length) return;
    const closeAll = () => wraps.forEach((w) => w.classList.remove('is-open'));

    wraps.forEach((wrap) => {
      const btn = wrap.querySelector('.ln-info-btn');
      if (!btn) return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !wrap.classList.contains('is-open');
        closeAll();
        if (willOpen) wrap.classList.add('is-open');
      });
    });

    document.addEventListener('click', closeAll);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAll();
    });
  }

  function renderWelcome(snapshot) {
    const profile = snapshot && snapshot.profile;
    const fullName = (profile && profile.fullName) || '';
    const firstName = fullName.trim().split(/\s+/)[0] || '';

    const heading = document.getElementById('dash-welcome-heading');
    if (heading) {
      heading.textContent = firstName ? `Ready to lock in, ${firstName}?` : 'Ready to lock in?';
    }
  }

  function renderContinueStudying(notes) {
    const section = document.getElementById('dash-continue-section');
    if (!section) return;
    if (!Array.isArray(notes) || notes.length === 0) {
      section.hidden = true;
      return;
    }

    const latest = notes[0];
    const img = document.getElementById('dash-continue-img');
    const title = document.getElementById('dash-continue-title');
    const label = document.getElementById('dash-continue-label');
    const meta = document.getElementById('dash-continue-meta');
    const link = document.getElementById('dash-continue-link');

    if (img) {
      img.src = getSafeThumbnail(latest);
      img.onerror = () => {
        img.src = 'assets/images/fallback-thumb.svg';
      };
    }
    if (title) {
      title.textContent = (latest.meta && latest.meta.title) || latest.title || 'Untitled Study Notes';
    }
    if (label) {
      label.textContent = latest.updatedAt ? 'Last updated notebook' : 'Latest saved notebook';
    }
    if (meta) {
      const dateStr = formatDate(latest.updatedAt || latest.createdAt);
      const ch = (latest.meta && latest.meta.channel) || '';
      meta.textContent = [ch, dateStr].filter(Boolean).join(' · ');
    }
    if (link) {
      link.href = `generate.html?noteId=${encodeURIComponent(latest.id)}`;
    }
    section.hidden = false;
  }

  function closeAllMenus() {
    document.querySelectorAll('.note-origin-menu:not([hidden])').forEach((m) => {
      m.classList.remove('is-open');
      m.hidden = true;
      const wrap = m.closest('.note-origin-menu-wrap');
      const trig = wrap && wrap.querySelector('.note-origin-trigger');
      if (trig) trig.setAttribute('aria-expanded', 'false');
      const c = m.closest('.dash-v2-nb-card');
      if (c) c.classList.remove('is-menu-open');
    });
  }

  async function handleToggleFavourite(noteId, btn) {
    const note = state.notes.find((n) => n.id === noteId);
    if (!note) return;
    const nextFav = !note.isFavourite;
    note.isFavourite = nextFav;
    btn.textContent = nextFav ? '★' : '☆';
    btn.classList.toggle('is-fav', nextFav);
    btn.setAttribute('aria-label', nextFav ? 'Remove from Favourites' : 'Add to Favourites');

    try {
      await window.LazyNotesCrypto.toggleFavouriteNote(noteId, nextFav);
      state.favCount = Math.max(0, state.favCount + (nextFav ? 1 : -1));
      const statFavs = document.getElementById('dash-stat-favs');
      if (statFavs) statFavs.textContent = String(state.favCount);
      showToast(nextFav ? 'Added to Favourites.' : 'Removed from Favourites.');
    } catch {
      note.isFavourite = !nextFav;
      btn.textContent = !nextFav ? '★' : '☆';
      btn.classList.toggle('is-fav', !nextFav);
      showToast('Could not update favourite right now.');
    }
  }

  function renderRecentNotebooks() {
    const skeletons = document.getElementById('dash-recent-skeletons');
    const emptyBox = document.getElementById('dash-recent-empty');
    const list = document.getElementById('dash-recent-list');
    if (skeletons) skeletons.hidden = true;
    if (!list || !emptyBox) return;

    list.replaceChildren();
    list.classList.toggle('is-list', state.viewMode === 'list');

    if (!state.notes.length) {
      emptyBox.hidden = false;
      list.hidden = true;
      setBooState('sleepy');
      return;
    }

    emptyBox.hidden = true;
    list.hidden = false;

    state.notes.slice(0, 6).forEach((note) => {
      const card = document.createElement('article');
      card.className = 'dash-v2-nb-card';

      const thumbLink = document.createElement('a');
      thumbLink.className = 'dash-v2-nb-thumb';
      thumbLink.href = `generate.html?noteId=${encodeURIComponent(note.id)}`;
      thumbLink.setAttribute('aria-label', `Open ${(note.meta && note.meta.title) || note.title || 'notebook'}`);

      const img = document.createElement('img');
      img.src = getSafeThumbnail(note);
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => {
        img.src = 'assets/images/fallback-thumb.svg';
      };
      thumbLink.appendChild(img);

      const body = document.createElement('div');
      body.className = 'dash-v2-nb-body';

      const titleLink = document.createElement('a');
      titleLink.className = 'dash-v2-nb-title';
      titleLink.href = `generate.html?noteId=${encodeURIComponent(note.id)}`;
      titleLink.textContent =
        (note.meta && note.meta.title) || note.title || 'Untitled Study Notes';

      const foot = document.createElement('div');
      foot.className = 'dash-v2-nb-foot';

      const dateEl = document.createElement('span');
      dateEl.className = 'dash-v2-nb-date';
      dateEl.textContent = formatDate(note.createdAt || note.updatedAt);

      const actions = document.createElement('div');
      actions.className = 'dash-v2-nb-actions';

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'dash-v2-icon-action' + (note.isFavourite ? ' is-fav' : '');
      favBtn.textContent = note.isFavourite ? '★' : '☆';
      favBtn.title = note.isFavourite ? 'Remove from Favourites' : 'Add to Favourites';
      favBtn.setAttribute('aria-label', favBtn.title);
      favBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleToggleFavourite(note.id, favBtn);
      });

      const menuWrap = document.createElement('div');
      menuWrap.className = 'note-origin-menu-wrap';

      const menuBtn = document.createElement('button');
      menuBtn.type = 'button';
      menuBtn.className = 'dash-v2-icon-action note-origin-trigger';
      menuBtn.textContent = '⋯';
      menuBtn.title = 'More options';
      menuBtn.setAttribute('aria-haspopup', 'menu');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.setAttribute('aria-label', 'More notebook options');

      const menu = document.createElement('div');
      menu.className = 'note-origin-menu';
      menu.setAttribute('role', 'menu');
      menu.hidden = true;

      const addMenuItem = (icon, label, handler) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'note-origin-item';
        btn.setAttribute('role', 'menuitem');
        const ico = document.createElement('span');
        ico.className = 'note-origin-item-icon';
        ico.setAttribute('aria-hidden', 'true');
        ico.textContent = icon;
        const txt = document.createElement('span');
        txt.textContent = label;
        btn.append(ico, txt);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeAllMenus();
          handler();
        });
        menu.appendChild(btn);
      };

      addMenuItem('↗', 'Open Note', () => {
        window.location.href = `generate.html?noteId=${encodeURIComponent(note.id)}`;
      });
      addMenuItem('↓', 'Download PDF', () => {
        if (window.LazyNotesPDF && typeof window.LazyNotesPDF.downloadStudyNotesPDF === 'function') {
          try {
            window.LazyNotesPDF.downloadStudyNotesPDF({ meta: note.meta, notes: note.notes });
          } catch (err) {
            showToast((err && err.message) || 'Could not start PDF export.');
          }
        }
      });

      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = menu.hidden;
        closeAllMenus();
        if (!willOpen) return;
        const rect = menuBtn.getBoundingClientRect();
        const openUp = window.innerHeight - rect.bottom < 160;
        menu.classList.toggle('origin-up', openUp);
        menu.classList.toggle('origin-down', !openUp);
        menu.hidden = false;
        card.classList.add('is-menu-open');
        menuBtn.setAttribute('aria-expanded', 'true');
        window.requestAnimationFrame(() => menu.classList.add('is-open'));
      });

      menuWrap.append(menuBtn, menu);
      actions.append(favBtn, menuWrap);
      foot.append(dateEl, actions);
      body.append(titleLink, foot);
      card.append(thumbLink, body);
      list.appendChild(card);
    });
  }

  function bindViewToggle() {
    const gridBtn = document.getElementById('dash-view-grid-btn');
    const listBtn = document.getElementById('dash-view-list-btn');
    if (!gridBtn || !listBtn) return;

    const apply = (mode) => {
      state.viewMode = mode;
      gridBtn.classList.toggle('is-active', mode === 'grid');
      listBtn.classList.toggle('is-active', mode === 'list');
      gridBtn.setAttribute('aria-pressed', String(mode === 'grid'));
      listBtn.setAttribute('aria-pressed', String(mode === 'list'));
      renderRecentNotebooks();
    };

    gridBtn.addEventListener('click', () => apply('grid'));
    listBtn.addEventListener('click', () => apply('list'));
  }

  async function loadDashboardData() {
    const errorBox = document.getElementById('dash-error');
    const errorText = document.getElementById('dash-error-text');
    const statTotal = document.getElementById('dash-stat-total');
    const statFavs = document.getElementById('dash-stat-favs');
    const statHourlyLeft = document.getElementById('dash-stat-hourly-left');
    const hourlyRingFill = document.getElementById('dash-hourly-ring-fill');
    const statQuotaLeft = document.getElementById('dash-stat-quota-left');
    const statGeneratedToday = document.getElementById('dash-stat-generated-today');
    const quotaRingFill = document.getElementById('dash-quota-ring-fill');
    const skeletons = document.getElementById('dash-recent-skeletons');

    if (errorBox) errorBox.hidden = true;
    if (skeletons) skeletons.hidden = false;

    try {
      const [notesRes, quotaRes] = await Promise.all([
        window.LazyNotesCrypto.listDecryptedNotes({ page: 1, pageSize: 6, order: 'newest' }),
        window.LazyNotesCrypto.getGenerationQuota().catch(() => null)
      ]);

      const stats = (notesRes && notesRes.stats) || {};
      const pagination = (notesRes && notesRes.pagination) || {};
      const notes = Array.isArray(notesRes && notesRes.notes) ? notesRes.notes.filter((n) => !n.corrupted) : [];
      state.notes = notes;

      const total =
        typeof stats.totalNotes === 'number'
          ? stats.totalNotes
          : typeof pagination.totalCount === 'number'
            ? pagination.totalCount
            : notes.length;
      const favs = typeof stats.favouriteNotes === 'number' ? stats.favouriteNotes : 0;
      state.favCount = favs;

      animateCounter(statTotal, total);
      animateCounter(statFavs, favs);

      if (quotaRes && quotaRes.quota) {
        const q = quotaRes.quota;
        const hourlyLimit = typeof q.hourlyLimit === 'number' && q.hourlyLimit > 0 ? q.hourlyLimit : null;
        const hourlyRemaining = typeof q.hourlyRemaining === 'number' ? q.hourlyRemaining : null;
        const dailyLimit = typeof q.dailyLimit === 'number' && q.dailyLimit > 0 ? q.dailyLimit : null;
        const dailyRemaining = typeof q.dailyRemaining === 'number' ? q.dailyRemaining : null;

        const generatedToday =
          dailyLimit !== null && dailyRemaining !== null
            ? Math.max(0, dailyLimit - dailyRemaining)
            : null;
        state.quotaExhausted =
          (hourlyRemaining !== null && hourlyRemaining <= 0) ||
          (dailyRemaining !== null && dailyRemaining <= 0);

        if (statHourlyLeft) {
          statHourlyLeft.textContent =
            hourlyLimit !== null && hourlyRemaining !== null
              ? `${hourlyRemaining}/${hourlyLimit}`
              : '—';
        }
        if (hourlyRingFill && hourlyLimit !== null && hourlyRemaining !== null) {
          const hourlyRatio = Math.max(0, Math.min(1, hourlyRemaining / hourlyLimit));
          hourlyRingFill.style.strokeDashoffset = (QUOTA_RING_CIRCUMFERENCE * (1 - hourlyRatio)).toFixed(2);
        }

        if (statQuotaLeft) {
          statQuotaLeft.textContent =
            dailyLimit !== null && dailyRemaining !== null
              ? `${dailyRemaining}/${dailyLimit}`
              : '—';
        }
        if (generatedToday !== null) {
          animateCounter(statGeneratedToday, generatedToday);
        } else if (statGeneratedToday) {
          statGeneratedToday.textContent = '—';
        }

        if (quotaRingFill && dailyLimit !== null && dailyRemaining !== null) {
          const dailyRatio = Math.max(0, Math.min(1, dailyRemaining / dailyLimit));
          quotaRingFill.style.strokeDashoffset = (QUOTA_RING_CIRCUMFERENCE * (1 - dailyRatio)).toFixed(2);
        }
        renderLimitInfoMessage(
          hourlyLimit,
          dailyLimit,
          hourlyRemaining,
          dailyRemaining,
          q.hourlyResetAt,
          q.dailyResetAt
        );
        if (state.quotaExhausted) {
          setBooState('resting');
        }
      } else {
        if (statHourlyLeft) statHourlyLeft.textContent = '—';
        if (statQuotaLeft) statQuotaLeft.textContent = '—';
        if (statGeneratedToday) statGeneratedToday.textContent = '—';
        const infoEl = document.getElementById('dash-limit-info-text');
        if (infoEl) infoEl.textContent = 'Unable to load usage limits right now.';
      }

      renderContinueStudying(notes);
      renderRecentNotebooks();
    } catch (err) {
      if (skeletons) skeletons.hidden = true;
      if (errorText) {
        errorText.textContent = (err && err.message) || 'Could not load your dashboard data right now.';
      }
      if (errorBox) errorBox.hidden = false;
    }
  }

  async function init() {
    const snapshot = await window.LazyNotesRouter.requireAuth();
    if (!snapshot) return;

    window.LazyNotesShell.mount({
      activePage: 'dashboard',
      pageTitle: 'Dashboard',
      snapshot
    });

    renderWelcome(snapshot);
    bindViewToggle();
    bindInfoTooltips();

    document.addEventListener('click', closeAllMenus);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllMenus();
    });

    window.LazyNotesAuth.subscribe((nextSnap) => {
      if (nextSnap && nextSnap.isAuthenticated) {
        renderWelcome(nextSnap);
      }
    });

    const retryBtn = document.getElementById('dash-retry-btn');
    if (retryBtn) {
      retryBtn.addEventListener('click', loadDashboardData);
    }

    await loadDashboardData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
