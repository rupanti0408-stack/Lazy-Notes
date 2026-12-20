/**
 * Lazy Notes — Collapsible Right-Sided Glassmorphism User Dashboard
 *
 * Mounted on `generate.html` for authenticated users.
 * Fetches real live statistics (`total`, `favourites`, `quota`, recent notes) directly
 * from `notes-crypto` — zero hardcoded stats, zero web storage for decrypted notes,
 * zero untrusted `innerHTML`.
 */

(() => {
  'use strict';

  const MOBILE_BP = 1080;

  function getInitials(name, email) {
    const src = (name || email || 'LN').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return src.slice(0, 2).toUpperCase();
  }

  function renderProfile(snapshot) {
    const profile = snapshot && snapshot.profile;
    const user = snapshot && snapshot.user;
    const fullName = (profile && profile.fullName) || (user && user.email) || 'Learner';
    const firstName = fullName.split(/\s+/)[0] || fullName;
    const avatarUrl = (profile && profile.avatarUrl) || '';

    const welcomeEl = document.getElementById('rd-welcome-msg');
    const nameEl = document.getElementById('rd-user-name');
    const avatarEl = document.getElementById('rd-user-avatar');

    if (welcomeEl) welcomeEl.textContent = `Welcome back, ${firstName}`;
    if (nameEl) nameEl.textContent = fullName;

    if (avatarEl) {
      avatarEl.replaceChildren();
      if (avatarUrl && /^(?:https:\/\/|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$)/i.test(avatarUrl)) {
        const img = document.createElement('img');
        img.src = avatarUrl;
        img.alt = fullName;
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => {
          avatarEl.replaceChildren(document.createTextNode(getInitials(fullName, user && user.email)));
        });
        avatarEl.appendChild(img);
      } else {
        avatarEl.textContent = getInitials(fullName, user && user.email);
      }
    }
  }

  function renderRecentNotes(notes) {
    const listEl = document.getElementById('rd-recent-list');
    if (!listEl) return;
    listEl.replaceChildren();

    if (!Array.isArray(notes) || notes.length === 0) {
      const empty = document.createElement('p');
      empty.style.margin = '0';
      empty.style.fontSize = '0.82rem';
      empty.style.color = 'var(--text-muted)';
      empty.textContent = 'No saved notes yet. Generate your first study guide!';
      listEl.appendChild(empty);
      return;
    }

    notes.slice(0, 4).forEach((note) => {
      const a = document.createElement('a');
      a.className = 'rd-recent-item';
      a.href = `generate.html?noteId=${encodeURIComponent(note.id)}`;

      const title = document.createElement('span');
      title.className = 'rd-recent-item-title';
      title.textContent =
        (note.meta && note.meta.title) || note.title || 'Untitled Study Notes';

      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = note.isFavourite ? '★' : '→';

      a.append(title, arrow);
      listEl.appendChild(a);
    });
  }

  async function refreshData() {
    const totalEl = document.getElementById('rd-stat-total');
    const favsEl = document.getElementById('rd-stat-favs');
    const quotaEl = document.getElementById('rd-stat-quota');

    try {
      const [notesRes, quotaRes] = await Promise.all([
        window.LazyNotesCrypto.listDecryptedNotes({ page: 1, pageSize: 4, order: 'newest' }),
        window.LazyNotesCrypto.getGenerationQuota().catch(() => null)
      ]);

      const stats = (notesRes && notesRes.stats) || {};
      const pagination = (notesRes && notesRes.pagination) || {};
      const total =
        typeof stats.totalNotes === 'number'
          ? stats.totalNotes
          : typeof pagination.totalCount === 'number'
            ? pagination.totalCount
            : 0;
      const favs = typeof stats.favouriteNotes === 'number' ? stats.favouriteNotes : 0;

      if (totalEl) totalEl.textContent = String(total);
      if (favsEl) favsEl.textContent = String(favs);

      if (quotaRes && quotaRes.quota && quotaEl) {
        quotaEl.textContent = `${quotaRes.quota.dailyRemaining}/${quotaRes.quota.dailyLimit}`;
      }

      renderRecentNotes((notesRes && notesRes.notes) || []);
    } catch {
      // Non-blocking; keep workspace usable
    }
  }

  function bindCollapseAndDrawer() {
    const layout = document.getElementById('glass-split-layout');
    const panel = document.getElementById('right-dashboard-panel');
    const backdrop = document.getElementById('rd-backdrop');
    const toggleBtn = document.getElementById('rd-toggle-btn');
    const closeBtn = document.getElementById('rd-close-btn');
    const logoutBtn = document.getElementById('rd-logout-btn');
    const themeBtn = document.getElementById('rd-theme-btn');

    if (!layout || !panel) return;

    function isMobile() {
      return window.innerWidth <= MOBILE_BP;
    }

    function setMobileOpen(open) {
      panel.classList.toggle('is-mobile-open', open);
      if (backdrop) backdrop.hidden = !open;
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(open));
    }

    function toggleDashboard() {
      if (isMobile()) {
        const open = !panel.classList.contains('is-mobile-open');
        setMobileOpen(open);
      } else {
        const collapsed = layout.classList.toggle('is-dashboard-collapsed');
        if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(!collapsed));
      }
    }

    if (toggleBtn) toggleBtn.addEventListener('click', toggleDashboard);
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        if (isMobile()) setMobileOpen(false);
        else {
          layout.classList.add('is-dashboard-collapsed');
          if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }
    if (backdrop) backdrop.addEventListener('click', () => setMobileOpen(false));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isMobile()) setMobileOpen(false);
    });

    if (themeBtn && window.LazyNotesTheme) {
      themeBtn.addEventListener('click', () => window.LazyNotesTheme.toggleTheme());
    }

    if (logoutBtn && window.LazyNotesShell) {
      logoutBtn.addEventListener('click', () => window.LazyNotesShell.handleLogout());
    }
  }

  function mount(snapshot) {
    renderProfile(snapshot);
    bindCollapseAndDrawer();
    refreshData();

    if (window.LazyNotesAuth && typeof window.LazyNotesAuth.subscribe === 'function') {
      window.LazyNotesAuth.subscribe((nextSnap) => {
        if (nextSnap && nextSnap.isAuthenticated) {
          renderProfile(nextSnap);
        }
      });
    }
  }

  window.LazyNotesRightDashboard = {
    mount,
    refreshData
  };
})();
