/**
 * Lazy Notes — Reusable Notes Library Controller (`my-notes.html` & `favourites.html`)
 *
 * Security & Performance Invariants:
 * - Decrypted notes live strictly in closure RAM (`notesById` Map) — NEVER persisted to
 *   localStorage, sessionStorage, or indexedDB.
 * - All note text is rendered strictly via DOM `textContent` (zero `innerHTML`).
 * - Reuses existing `notes-crypto` Edge Function and `LazyNotesPDF` exporter.
 */

(() => {
  'use strict';

  const PAGE_SIZE = 12;
  const IS_FAVOURITES_PAGE = document.body && document.body.dataset.libraryMode === 'favourites';

  const el = {
    refreshBtn: document.getElementById('dashboard-refresh-btn'),
    searchInput: document.getElementById('dashboard-search-input'),
    favFilterBtn: document.getElementById('dashboard-fav-filter'),
    sortSelect: document.getElementById('dashboard-sort-select'),
    viewGridBtn: document.getElementById('view-grid-btn'),
    viewListBtn: document.getElementById('view-list-btn'),
    folderBar: document.getElementById('library-folder-bar'),

    errorBox: document.getElementById('dashboard-error'),
    errorText: document.getElementById('dashboard-error-text'),
    retryBtn: document.getElementById('dashboard-retry-btn'),
    skeletons: document.getElementById('dashboard-skeletons'),
    emptyBox: document.getElementById('dashboard-empty'),
    emptyMascot: document.getElementById('dashboard-empty-mascot'),
    emptyTitle: document.getElementById('dashboard-empty-title'),
    emptyDesc: document.getElementById('dashboard-empty-desc'),
    clearFiltersBtn: document.getElementById('dashboard-clear-filters-btn'),
    notesContainer: document.getElementById('dashboard-notes-container'),
    paginationBar: document.getElementById('dashboard-pagination'),
    paginationInfo: document.getElementById('dashboard-pagination-info'),
    loadMoreBtn: document.getElementById('dashboard-load-more-btn'),

    editModal: document.getElementById('edit-note-modal'),
    editCloseBtn: document.getElementById('edit-modal-close'),
    editCancelBtn: document.getElementById('edit-note-cancel'),
    editForm: document.getElementById('edit-note-form'),
    editError: document.getElementById('edit-note-error'),
    editTitle: document.getElementById('edit-note-title'),
    editFolder: document.getElementById('edit-note-folder'),
    editOverview: document.getElementById('edit-note-overview'),
    editSummary: document.getElementById('edit-note-summary'),
    editTakeaways: document.getElementById('edit-note-takeaways'),
    editSaveBtn: document.getElementById('edit-note-save-btn'),

    deleteModal: document.getElementById('delete-note-modal'),
    deleteDesc: document.getElementById('delete-modal-desc'),
    deleteCancelBtn: document.getElementById('delete-note-cancel'),
    deleteConfirmBtn: document.getElementById('delete-note-confirm')
  };

  // Strictly in-memory session state (zero web storage persistence)
  const state = {
    isLoading: false,
    notesById: new Map(),
    page: 1,
    totalCount: 0,
    hasMore: false,
    searchQuery: '',
    favouriteOnly: IS_FAVOURITES_PAGE,
    activeFolder: 'all',
    sort: 'newest',
    viewMode: 'grid',
    editingNoteId: null,
    deletingNoteId: null
  };

  let searchDebounceTimer = null;

  function showToast(msg, variant = 'info') {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg, variant);
    }
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
  }

  function getFilteredSortedNotes() {
    const query = state.searchQuery.trim().toLowerCase();
    let list = Array.from(state.notesById.values());

    if (state.favouriteOnly) {
      list = list.filter((n) => Boolean(n.isFavourite));
    }

    if (state.activeFolder === 'pinned') {
      list = list.filter((n) => Boolean(n.meta && n.meta.pinned));
    } else if (state.activeFolder && state.activeFolder !== 'all') {
      list = list.filter((n) => ((n.meta && n.meta.folder) || '').trim().toLowerCase() === state.activeFolder.toLowerCase());
    }

    if (query) {
      list = list.filter((n) => {
        const title = ((n.meta && n.meta.title) || n.title || '').toLowerCase();
        const channel = ((n.meta && n.meta.channel) || n.channel || '').toLowerCase();
        const folder = ((n.meta && n.meta.folder) || '').toLowerCase();
        const summary = ((n.notes && (n.notes.summary || n.notes.overview)) || '').toLowerCase();
        return title.includes(query) || channel.includes(query) || folder.includes(query) || summary.includes(query);
      });
    }

    list.sort((a, b) => {
      const pinA = Boolean(a.meta && a.meta.pinned) ? 1 : 0;
      const pinB = Boolean(b.meta && b.meta.pinned) ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;

      if (state.sort === 'title') {
        const ta = ((a.meta && a.meta.title) || a.title || '').toLowerCase();
        const tb = ((b.meta && b.meta.title) || b.title || '').toLowerCase();
        return ta.localeCompare(tb);
      }
      const da = Date.parse(a.createdAt || 0) || 0;
      const db = Date.parse(b.createdAt || 0) || 0;
      return state.sort === 'oldest' ? da - db : db - da;
    });

    return list;
  }

  function renderFolderBar() {
    if (!el.folderBar || IS_FAVOURITES_PAGE) return;
    const allNotes = Array.from(state.notesById.values());
    if (allNotes.length === 0) {
      el.folderBar.hidden = true;
      return;
    }

    const folderCounts = new Map();
    let pinnedCount = 0;
    allNotes.forEach((n) => {
      if (n.meta && n.meta.pinned) pinnedCount += 1;
      const f = n.meta && typeof n.meta.folder === 'string' ? n.meta.folder.trim() : '';
      if (f) folderCounts.set(f, (folderCounts.get(f) || 0) + 1);
    });

    if (pinnedCount === 0 && folderCounts.size === 0) {
      el.folderBar.hidden = true;
      return;
    }

    el.folderBar.replaceChildren();
    const makeChip = (key, label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'folder-chip';
      btn.classList.toggle('is-active', state.activeFolder === key);
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(state.activeFolder === key));
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.activeFolder = key;
        renderFolderBar();
        renderNotes();
      });
      return btn;
    };

    el.folderBar.appendChild(makeChip('all', `All (${allNotes.length})`));
    if (pinnedCount > 0) {
      el.folderBar.appendChild(makeChip('pinned', `Pinned (${pinnedCount})`));
    }
    Array.from(folderCounts.keys())
      .sort((a, b) => a.localeCompare(b))
      .forEach((folderName) => {
        el.folderBar.appendChild(makeChip(folderName, `${folderName} (${folderCounts.get(folderName)})`));
      });

    el.folderBar.hidden = false;
  }

  async function handleTogglePin(noteId) {
    const note = state.notesById.get(noteId);
    if (!note || note.corrupted) return;
    const nextPinned = !(note.meta && note.meta.pinned);
    const updatedBundle = {
      meta: { ...(note.meta || {}), pinned: nextPinned },
      notes: note.notes || {}
    };
    try {
      const res = await window.LazyNotesCrypto.updateEncryptedNote(noteId, updatedBundle);
      if (res && res.note) {
        state.notesById.set(noteId, res.note);
      } else {
        note.meta = updatedBundle.meta;
      }
      renderFolderBar();
      renderNotes();
      showToast(nextPinned ? 'Notebook pinned to top.' : 'Notebook unpinned.');
    } catch (err) {
      showToast((err && err.message) || 'Could not update pin status.');
    }
  }

  function buildNoteCard(note) {
    const card = document.createElement('article');
    card.className = 'note-card';
    if (note.corrupted) card.classList.add('is-corrupted');

    // Thumbnail
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'note-card-thumb-wrap';
    const img = document.createElement('img');
    img.className = 'note-card-thumb';
    const rawThumb = note.meta && note.meta.thumbnailUrl;
    img.src = rawThumb && /^https:\/\//i.test(rawThumb) ? rawThumb : 'assets/images/fallback-thumb.svg';
    img.alt = (note.meta && note.meta.title) || 'Video thumbnail';
    img.loading = 'lazy';
    img.onerror = () => {
      img.onerror = null;
      img.src = 'assets/images/fallback-thumb.svg';
    };
    thumbWrap.appendChild(img);

    if (note.meta && note.meta.formattedDuration) {
      const dur = document.createElement('span');
      dur.className = 'note-card-duration';
      dur.textContent = note.meta.formattedDuration;
      thumbWrap.appendChild(dur);
    }

    // Body
    const body = document.createElement('div');
    body.className = 'note-card-body';

    const metaTop = document.createElement('div');
    metaTop.className = 'note-card-meta';
    const ch = document.createElement('span');
    ch.textContent = (note.meta && note.meta.channel) || note.channel || 'YouTube';
    const dt = document.createElement('span');
    dt.textContent = formatDate(note.updatedAt || note.createdAt);
    metaTop.append(ch, dt);

    const title = document.createElement('h3');
    title.className = 'note-card-title';
    title.textContent = note.corrupted
      ? 'Unreadable Encrypted Note'
      : (note.meta && note.meta.title) || note.title || 'Untitled Study Notes';

    const excerpt = document.createElement('p');
    excerpt.className = 'note-card-excerpt';
    excerpt.textContent = note.corrupted
      ? 'This note could not be decrypted. You may safely delete it.'
      : (note.notes && (note.notes.overview || note.notes.summary)) || 'Structured study notes ready to view.';

    const actions = document.createElement('div');
    actions.className = 'note-card-actions note-card-actions-compact';

    if (!note.corrupted) {
      const openLink = document.createElement('a');
      openLink.href = `generate.html?noteId=${encodeURIComponent(note.id)}`;
      openLink.className = 'btn btn-primary btn-xs note-open-primary';
      openLink.textContent = 'Open Note';
      actions.appendChild(openLink);
    }

    // Origin-aware More Actions Menu (reveals Favourite, Pin, Edit, PDF, Delete cleanly)
    const menuItems = [];
    if (!note.corrupted) {
      menuItems.push({
        label: note.isFavourite ? 'Remove Favourite' : 'Add to Favourites',
        icon: note.isFavourite ? '★' : '☆',
        active: Boolean(note.isFavourite),
        onClick: () => handleToggleFavourite(note.id)
      });

      if (!IS_FAVOURITES_PAGE) {
        const isPinned = Boolean(note.meta && note.meta.pinned);
        menuItems.push({
          label: isPinned ? 'Unpin Note' : 'Pin to Top',
          icon: '📌',
          active: isPinned,
          onClick: () => handleTogglePin(note.id)
        });
      }

      if (!IS_FAVOURITES_PAGE && el.editModal) {
        menuItems.push({
          label: 'Edit Note',
          icon: '✎',
          onClick: () => openEditModal(note.id)
        });
      }

      menuItems.push({
        label: 'Download PDF',
        icon: '↓',
        onClick: () => {
          if (window.LazyNotesPDF && typeof window.LazyNotesPDF.downloadStudyNotesPDF === 'function') {
            try {
              window.LazyNotesPDF.downloadStudyNotesPDF({ meta: note.meta, notes: note.notes });
            } catch (err) {
              showToast((err && err.message) || 'Could not start PDF export.');
            }
          }
        }
      });
    }

    if (!IS_FAVOURITES_PAGE && el.deleteModal) {
      menuItems.push({ divider: true });
      menuItems.push({
        label: 'Delete',
        icon: '×',
        danger: true,
        onClick: () => openDeleteModal(note.id)
      });
    }

    if (menuItems.length > 0) {
      const menuWrap = document.createElement('div');
      menuWrap.className = 'note-origin-menu-wrap';

      const menuBtn = document.createElement('button');
      menuBtn.type = 'button';
      menuBtn.className = 'btn btn-secondary btn-xs note-origin-trigger';
      menuBtn.setAttribute('aria-haspopup', 'menu');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.setAttribute('aria-label', 'More note options');
      menuBtn.title = 'More options';
      menuBtn.textContent = '⋯';

      const menu = document.createElement('div');
      menu.className = 'note-origin-menu';
      menu.setAttribute('role', 'menu');
      menu.hidden = true;

      const closeThisMenu = () => {
        menu.classList.remove('is-open');
        menu.hidden = true;
        menuBtn.setAttribute('aria-expanded', 'false');
        card.classList.remove('is-menu-open');
      };

      menuItems.forEach((item) => {
        if (item.divider) {
          const hr = document.createElement('div');
          hr.className = 'note-origin-divider';
          hr.setAttribute('role', 'separator');
          menu.appendChild(hr);
          return;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className =
          'note-origin-item' +
          (item.danger ? ' is-danger' : '') +
          (item.active ? ' is-active' : '');
        btn.setAttribute('role', 'menuitem');

        const ico = document.createElement('span');
        ico.className = 'note-origin-item-icon';
        ico.setAttribute('aria-hidden', 'true');
        ico.textContent = item.icon;

        const txt = document.createElement('span');
        txt.textContent = item.label;

        btn.append(ico, txt);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeThisMenu();
          item.onClick();
        });
        menu.appendChild(btn);
      });

      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = menu.hidden;

        // Close any other open note menu first
        document.querySelectorAll('.note-origin-menu:not([hidden])').forEach((other) => {
          other.classList.remove('is-open');
          other.hidden = true;
          const wrap = other.closest('.note-origin-menu-wrap');
          const trig = wrap && wrap.querySelector('.note-origin-trigger');
          if (trig) trig.setAttribute('aria-expanded', 'false');
          const otherCard = other.closest('.note-card');
          if (otherCard) otherCard.classList.remove('is-menu-open');
        });

        if (!willOpen) return;

        // Origin-aware placement: open upward if close to bottom of viewport
        const rect = menuBtn.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUp = spaceBelow < 220;
        menu.classList.toggle('origin-up', openUp);
        menu.classList.toggle('origin-down', !openUp);

        menu.hidden = false;
        card.classList.add('is-menu-open');
        menuBtn.setAttribute('aria-expanded', 'true');
        window.requestAnimationFrame(() => {
          menu.classList.add('is-open');
        });
      });

      menuWrap.append(menuBtn, menu);
      actions.appendChild(menuWrap);
    }

    if (!window.__lnNoteOriginMenuBound) {
      window.__lnNoteOriginMenuBound = true;
      const closeAllMenus = () => {
        document.querySelectorAll('.note-origin-menu:not([hidden])').forEach((m) => {
          m.classList.remove('is-open');
          m.hidden = true;
          const wrap = m.closest('.note-origin-menu-wrap');
          const trig = wrap && wrap.querySelector('.note-origin-trigger');
          if (trig) trig.setAttribute('aria-expanded', 'false');
          const c = m.closest('.note-card');
          if (c) c.classList.remove('is-menu-open');
        });
      };
      document.addEventListener('click', closeAllMenus);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllMenus();
      });
    }

    if (note.meta && note.meta.folder) {
      const folderBadge = document.createElement('span');
      folderBadge.className = 'note-folder-badge';
      folderBadge.textContent = note.meta.folder;
      metaTop.appendChild(folderBadge);
    }

    body.append(metaTop, title, excerpt, actions);
    card.append(thumbWrap, body);
    return card;
  }

  function renderNotes() {
    if (el.skeletons) el.skeletons.hidden = true;
    if (!el.notesContainer || !el.emptyBox) return;

    renderFolderBar();
    const visible = getFilteredSortedNotes();
    el.notesContainer.replaceChildren();
    el.notesContainer.classList.toggle('is-list-view', state.viewMode === 'list');

    const hasActiveFilter = Boolean(
      state.searchQuery.trim() ||
      (!IS_FAVOURITES_PAGE && state.favouriteOnly) ||
      (state.activeFolder && state.activeFolder !== 'all')
    );

    if (visible.length === 0) {
      el.notesContainer.hidden = true;
      el.emptyBox.hidden = false;
      if (el.clearFiltersBtn) el.clearFiltersBtn.hidden = !hasActiveFilter;
      if (hasActiveFilter) {
        if (el.emptyMascot) {
          el.emptyMascot.src = 'assets/images/boo-detective.png';
          el.emptyMascot.alt = 'Detective Lazy Boo holding a magnifying glass';
        }
        if (el.emptyTitle) el.emptyTitle.textContent = "Couldn't find that one!";
        if (el.emptyDesc) el.emptyDesc.textContent = 'Try another search or clear your active filters.';
      } else if (IS_FAVOURITES_PAGE) {
        if (el.emptyMascot) {
          el.emptyMascot.src = 'assets/images/boo-sleepy.png';
          el.emptyMascot.alt = 'Sleepy Lazy Boo waiting for favourite notes';
        }
        if (el.emptyTitle) el.emptyTitle.textContent = 'No favourite notes yet';
        if (el.emptyDesc) el.emptyDesc.textContent = 'Star any note in My Notes to keep your best lectures right here.';
      } else {
        if (el.emptyMascot) {
          el.emptyMascot.src = 'assets/images/boo-sleepy.png';
          el.emptyMascot.alt = 'Sleepy Lazy Boo waiting for your first YouTube link';
        }
        if (el.emptyTitle) el.emptyTitle.textContent = 'Nothing to study yet?';
        if (el.emptyDesc) el.emptyDesc.textContent = 'Wake me up with a YouTube link!';
      }
    } else {
      el.emptyBox.hidden = true;
      el.notesContainer.hidden = false;
      visible.forEach((n) => el.notesContainer.appendChild(buildNoteCard(n)));
    }

    if (el.paginationBar && el.paginationInfo && el.loadMoreBtn) {
      const loaded = state.notesById.size;
      el.paginationBar.hidden = loaded === 0 || !state.hasMore;
      el.paginationInfo.textContent = `Showing ${loaded} of ${state.totalCount} notes`;
      el.loadMoreBtn.disabled = state.isLoading;
    }
  }

  async function fetchNotes({ reset = false } = {}) {
    if (state.isLoading) return;
    state.isLoading = true;
    if (el.errorBox) el.errorBox.hidden = true;

    if (reset) {
      state.page = 1;
      state.notesById.clear();
      if (el.skeletons) el.skeletons.hidden = false;
      if (el.notesContainer) el.notesContainer.hidden = true;
      if (el.emptyBox) el.emptyBox.hidden = true;
    }

    try {
      const res = await window.LazyNotesCrypto.listDecryptedNotes({
        page: state.page,
        pageSize: PAGE_SIZE,
        favouritesOnly: IS_FAVOURITES_PAGE ? true : state.favouriteOnly,
        order: state.sort === 'oldest' ? 'oldest' : 'newest'
      });

      const batch = Array.isArray(res && res.notes) ? res.notes : [];
      batch.forEach((n) => {
        if (n && n.id) state.notesById.set(n.id, n);
      });

      const pagination = (res && res.pagination) || {};
      state.totalCount =
        typeof pagination.totalCount === 'number' ? pagination.totalCount : state.notesById.size;
      state.hasMore = Boolean(pagination.hasMore);
      renderNotes();
    } catch (err) {
      if (el.skeletons) el.skeletons.hidden = true;
      if (el.errorText) el.errorText.textContent = (err && err.message) || 'Failed to load your notes.';
      if (el.errorBox) el.errorBox.hidden = false;
    } finally {
      state.isLoading = false;
      if (el.loadMoreBtn) el.loadMoreBtn.disabled = false;
    }
  }

  async function handleToggleFavourite(noteId) {
    const note = state.notesById.get(noteId);
    if (!note) return;
    const prevVal = Boolean(note.isFavourite);
    const nextVal = !prevVal;

    // Optimistic instant UI update (roll back cleanly if backend fails)
    note.isFavourite = nextVal;
    const removedOnFavPage = IS_FAVOURITES_PAGE && !nextVal;
    if (removedOnFavPage) {
      state.notesById.delete(noteId);
    }
    renderNotes();
    showToast(nextVal ? 'Added to Favourites.' : 'Removed from Favourites.');

    try {
      await window.LazyNotesCrypto.toggleFavouriteNote(noteId, nextVal);
    } catch (err) {
      note.isFavourite = prevVal;
      if (removedOnFavPage) {
        state.notesById.set(noteId, note);
      }
      renderNotes();
      showToast((err && err.message) || 'Could not update favourite status.');
    }
  }

  function openEditModal(noteId) {
    const note = state.notesById.get(noteId);
    if (!note || !el.editModal) return;
    state.editingNoteId = noteId;
    if (el.editError) el.editError.hidden = true;
    if (el.editTitle) el.editTitle.value = (note.meta && note.meta.title) || note.title || '';
    if (el.editFolder) el.editFolder.value = (note.meta && note.meta.folder) || '';
    if (el.editOverview) el.editOverview.value = (note.notes && note.notes.overview) || '';
    if (el.editSummary) el.editSummary.value = (note.notes && note.notes.summary) || '';
    if (el.editTakeaways) {
      const list = (note.notes && Array.isArray(note.notes.keyTakeaways) && note.notes.keyTakeaways) || [];
      el.editTakeaways.value = list.join('\n');
    }
    el.editModal.hidden = false;
  }

  function closeEditModal() {
    state.editingNoteId = null;
    if (el.editModal) el.editModal.hidden = true;
  }

  function openDeleteModal(noteId) {
    const note = state.notesById.get(noteId);
    if (!note || !el.deleteModal) return;
    state.deletingNoteId = noteId;
    if (el.deleteDesc) {
      const t = (note.meta && note.meta.title) || note.title || 'this note';
      el.deleteDesc.textContent = `Permanently delete "${t}"? This action cannot be undone.`;
    }
    el.deleteModal.hidden = false;
  }

  function closeDeleteModal() {
    state.deletingNoteId = null;
    if (el.deleteModal) el.deleteModal.hidden = true;
  }

  function bindEvents() {
    if (el.refreshBtn) el.refreshBtn.addEventListener('click', () => fetchNotes({ reset: true }));
    if (el.retryBtn) el.retryBtn.addEventListener('click', () => fetchNotes({ reset: true }));

    if (el.searchInput) {
      el.searchInput.addEventListener('input', () => {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
          state.searchQuery = el.searchInput.value || '';
          renderNotes();
        }, 250);
      });
    }

    if (el.favFilterBtn && !IS_FAVOURITES_PAGE) {
      el.favFilterBtn.addEventListener('click', () => {
        state.favouriteOnly = !state.favouriteOnly;
        el.favFilterBtn.setAttribute('aria-pressed', String(state.favouriteOnly));
        el.favFilterBtn.classList.toggle('btn-primary', state.favouriteOnly);
        el.favFilterBtn.classList.toggle('btn-secondary', !state.favouriteOnly);
        fetchNotes({ reset: true });
      });
    }

    if (el.sortSelect) {
      el.sortSelect.addEventListener('change', () => {
        state.sort = el.sortSelect.value || 'newest';
        renderNotes();
      });
    }

    if (el.viewGridBtn && el.viewListBtn) {
      el.viewGridBtn.addEventListener('click', () => {
        state.viewMode = 'grid';
        el.viewGridBtn.classList.add('is-active');
        el.viewListBtn.classList.remove('is-active');
        renderNotes();
      });
      el.viewListBtn.addEventListener('click', () => {
        state.viewMode = 'list';
        el.viewListBtn.classList.add('is-active');
        el.viewGridBtn.classList.remove('is-active');
        renderNotes();
      });
    }

    if (el.clearFiltersBtn) {
      el.clearFiltersBtn.addEventListener('click', () => {
        state.searchQuery = '';
        state.activeFolder = 'all';
        if (el.searchInput) el.searchInput.value = '';
        if (!IS_FAVOURITES_PAGE && state.favouriteOnly) {
          state.favouriteOnly = false;
          if (el.favFilterBtn) {
            el.favFilterBtn.setAttribute('aria-pressed', 'false');
            el.favFilterBtn.classList.remove('btn-primary');
            el.favFilterBtn.classList.add('btn-secondary');
          }
          fetchNotes({ reset: true });
          return;
        }
        renderNotes();
      });
    }

    if (el.loadMoreBtn) {
      el.loadMoreBtn.addEventListener('click', () => {
        if (!state.hasMore || state.isLoading) return;
        state.page += 1;
        fetchNotes({ reset: false });
      });
    }

    // Edit Modal Events
    if (el.editCloseBtn) el.editCloseBtn.addEventListener('click', closeEditModal);
    if (el.editCancelBtn) el.editCancelBtn.addEventListener('click', closeEditModal);
    if (el.editForm) {
      el.editForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const note = state.notesById.get(state.editingNoteId);
        if (!note) return;

        const newTitle = (el.editTitle && el.editTitle.value ? el.editTitle.value : '').trim();
        if (!newTitle) {
          if (el.editError) {
            el.editError.textContent = 'Note title cannot be empty.';
            el.editError.hidden = false;
          }
          return;
        }

        const newFolder = (el.editFolder && el.editFolder.value ? el.editFolder.value : '').trim().slice(0, 40);
        const updatedBundle = {
          meta: { ...(note.meta || {}), title: newTitle, folder: newFolder },
          notes: {
            ...(note.notes || {}),
            overview: el.editOverview ? el.editOverview.value.trim() : '',
            summary: el.editSummary ? el.editSummary.value.trim() : '',
            keyTakeaways: el.editTakeaways
              ? el.editTakeaways.value
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : []
          }
        };

        if (el.editSaveBtn) {
          el.editSaveBtn.disabled = true;
          el.editSaveBtn.textContent = 'Saving...';
        }
        try {
          await window.LazyNotesCrypto.updateEncryptedNote(note.id, updatedBundle);
          note.meta = updatedBundle.meta;
          note.notes = updatedBundle.notes;
          note.title = newTitle;
          note.updatedAt = new Date().toISOString();
          closeEditModal();
          renderNotes();
          showToast('Note updated and re-encrypted.');
        } catch (err) {
          if (el.editError) {
            el.editError.textContent = (err && err.message) || 'Failed to save changes.';
            el.editError.hidden = false;
          }
        } finally {
          if (el.editSaveBtn) {
            el.editSaveBtn.disabled = false;
            el.editSaveBtn.textContent = 'Save Changes';
          }
        }
      });
    }

    // Delete Modal Events
    if (el.deleteCancelBtn) el.deleteCancelBtn.addEventListener('click', closeDeleteModal);
    if (el.deleteConfirmBtn) {
      el.deleteConfirmBtn.addEventListener('click', async () => {
        const id = state.deletingNoteId;
        if (!id) return;
        el.deleteConfirmBtn.disabled = true;
        el.deleteConfirmBtn.textContent = 'Deleting...';
        try {
          await window.LazyNotesCrypto.deleteEncryptedNote(id);
          const cardEl = el.notesContainer
            ? el.notesContainer.querySelector(`a[href*="noteId=${encodeURIComponent(id)}"]`)?.closest('.note-card')
            : null;
          closeDeleteModal();
          state.notesById.delete(id);
          if (cardEl) {
            cardEl.classList.add('is-removing');
            window.setTimeout(() => renderNotes(), 240);
          } else {
            renderNotes();
          }
          showToast('Study note deleted.', 'success');
        } catch (err) {
          showToast((err && err.message) || 'Could not delete note.', 'error');
        } finally {
          el.deleteConfirmBtn.disabled = false;
          el.deleteConfirmBtn.textContent = 'Delete Note';
        }
      });
    }
  }

  async function init() {
    const snapshot = await window.LazyNotesRouter.requireAuth();
    if (!snapshot) return;

    window.LazyNotesShell.mount({
      activePage: IS_FAVOURITES_PAGE ? 'favourites' : 'my-notes',
      pageTitle: IS_FAVOURITES_PAGE ? 'Favourites' : 'My Notes',
      snapshot
    });

    bindEvents();
    try {
      const q = new URLSearchParams(window.location.search).get('q');
      if (q && q.trim()) {
        state.searchQuery = q.trim();
        if (el.searchInput) el.searchInput.value = state.searchQuery;
      }
    } catch {
      // ignore
    }
    await fetchNotes({ reset: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
