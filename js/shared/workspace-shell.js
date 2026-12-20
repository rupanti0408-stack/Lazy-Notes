/**
 * Lazy Notes — Shared Authenticated Workspace Shell
 *
 * Mounts and manages the consistent Sidebar Navigation, Topbar, Mobile Drawer,
 * Profile Dropdown, Theme Toggle, and Secure Logout across all protected pages.
 * Renders all user profile data strictly via `textContent` (zero untrusted `innerHTML`).
 */

(() => {
  'use strict';

  const NAV_ITEMS = [
    {
      id: 'dashboard',
      href: 'dashboard.html',
      label: 'Dashboard',
      svgPath:
        '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>'
    },
    {
      id: 'generate',
      href: 'generate.html',
      label: 'Generate Notes',
      svgPath:
        '<path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>'
    },
    {
      id: 'my-notes',
      href: 'my-notes.html',
      label: 'My Notes',
      svgPath:
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="13" y2="17"></line>'
    },
    {
      id: 'favourites',
      href: 'favourites.html',
      label: 'Favourites',
      svgPath:
        '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>'
    },
    {
      id: 'settings',
      href: 'settings.html',
      label: 'Settings',
      svgPath:
        '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>'
    }
  ];

  function createIconSvg(pathMarkup, size = 18) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    // Static trusted icon SVG paths defined in NAV_ITEMS above
    svg.innerHTML = pathMarkup;
    return svg;
  }

  function getInitials(name, email) {
    const src = (name || email || 'LN').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return src.slice(0, 2).toUpperCase();
  }

  const SAFE_AVATAR_RE = /^(?:https:\/\/|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$)/i;

  function renderAvatarInto(container, avatarUrl, displayName, email) {
    if (!container) return;
    container.replaceChildren();
    if (avatarUrl && SAFE_AVATAR_RE.test(avatarUrl)) {
      const img = document.createElement('img');
      img.src = avatarUrl;
      img.alt = displayName;
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => {
        container.replaceChildren(document.createTextNode(getInitials(displayName, email)));
      });
      container.appendChild(img);
    } else {
      container.textContent = getInitials(displayName, email);
    }
  }

  function ensureSidebarUserCard() {
    const sidebar = document.getElementById('workspace-sidebar');
    const sidebarNav = document.getElementById('workspace-sidebar-nav');
    if (!sidebar || !sidebarNav) return;

    let card = sidebar.querySelector('.tri-user-card');
    if (!card) {
      card = document.createElement('a');
      card.href = 'settings.html';
      card.className = 'tri-user-card';
      card.style.textDecoration = 'none';
      card.setAttribute('aria-label', 'Account profile and settings');

      const avatar = document.createElement('div');
      avatar.id = 'tri-user-avatar';
      avatar.className = 'tri-user-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = 'LN';

      const meta = document.createElement('div');
      meta.className = 'tri-user-meta';

      const name = document.createElement('div');
      name.id = 'tri-user-name';
      name.className = 'tri-user-name';
      name.textContent = 'Account';

      const sub = document.createElement('div');
      sub.id = 'tri-user-email';
      sub.className = 'tri-user-quota';
      sub.textContent = '';

      meta.append(name, sub);
      card.append(avatar, meta);
      sidebar.insertBefore(card, sidebarNav);
    }
  }

  function updateProfileUI(snapshot) {
    const profile = snapshot && snapshot.profile;
    const user = snapshot && snapshot.user;
    const displayName = (profile && profile.fullName) || (user && user.email) || 'Account';
    const email = (profile && profile.email) || (user && user.email) || '';
    const avatarUrl = (profile && profile.avatarUrl) || '';

    const nameEl = document.getElementById('topbar-user-name');
    const ddNameEl = document.getElementById('topbar-dropdown-name');
    const ddEmailEl = document.getElementById('topbar-dropdown-email');
    const avatarEl = document.getElementById('topbar-user-avatar');

    const sidebarNameEl = document.getElementById('tri-user-name');
    const sidebarEmailEl = document.getElementById('tri-user-email');
    const sidebarAvatarEl = document.getElementById('tri-user-avatar');

    if (nameEl) nameEl.textContent = displayName;
    if (ddNameEl) ddNameEl.textContent = displayName;
    if (ddEmailEl) ddEmailEl.textContent = email;
    if (sidebarNameEl) sidebarNameEl.textContent = displayName;
    if (sidebarEmailEl) {
      sidebarEmailEl.textContent = '';
      sidebarEmailEl.hidden = true;
    }

    renderAvatarInto(avatarEl, avatarUrl, displayName, email);
    renderAvatarInto(sidebarAvatarEl, avatarUrl, displayName, email);
  }

  async function handleLogout() {
    try {
      if (window.LazyNotesPDF && typeof window.LazyNotesPDF.cancelExport === 'function') {
        window.LazyNotesPDF.cancelExport();
      }
      if (window.LazyNotesCrypto && typeof window.LazyNotesCrypto.resetCryptoState === 'function') {
        window.LazyNotesCrypto.resetCryptoState();
      }
      if (window.LazyNotesAuth && typeof window.LazyNotesAuth.signOut === 'function') {
        await window.LazyNotesAuth.signOut();
      }
    } catch {
      // Proceed to redirect even if signOut returned a transient warning
    }
    window.location.replace('index.html');
  }

  function mount({ activePage = 'dashboard', pageTitle = 'Dashboard', snapshot = null } = {}) {
    ensureSidebarUserCard();
    const sidebarNav = document.getElementById('workspace-sidebar-nav');
    if (sidebarNav) {
      sidebarNav.replaceChildren();
      const label = document.createElement('div');
      label.className = 'sidebar-section-label';
      label.textContent = 'Workspace';
      sidebarNav.appendChild(label);

      NAV_ITEMS.forEach((item, idx) => {
        const link = document.createElement('a');
        link.href = item.href;
        link.className = 'sidebar-link' + (item.id === activePage ? ' is-active' : '');
        link.style.setProperty('--nav-idx', String(idx));
        if (item.id === activePage) {
          link.setAttribute('aria-current', 'page');
        }
        link.appendChild(createIconSvg(item.svgPath, 18));
        const span = document.createElement('span');
        span.textContent = item.label;
        link.appendChild(span);
        sidebarNav.appendChild(link);
      });
    }

    const titleEl = document.getElementById('workspace-page-title');
    if (titleEl) titleEl.textContent = pageTitle;

    // Sidebar toggle (desktop collapse + mobile drawer)
    const sidebar = document.getElementById('workspace-sidebar');
    const workspaceBody = sidebar && sidebar.closest('.workspace-body');
    const backdrop = document.getElementById('sidebar-backdrop');
    const openBtn = document.getElementById('sidebar-open-btn');
    const closeBtn = document.getElementById('sidebar-close-btn');
    const isMobileViewport = () => window.innerWidth <= 900;

    function playDrawerReveal() {
      if (!sidebar) return;
      sidebar.classList.remove('is-drawer-revealing');
      void sidebar.offsetWidth;
      sidebar.classList.add('is-drawer-revealing');
    }

    function setSidebarOpen(open) {
      if (!sidebar || !backdrop) return;
      sidebar.classList.toggle('is-open', open);
      backdrop.hidden = !open;
      if (openBtn) openBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        playDrawerReveal();
      } else {
        sidebar.classList.remove('is-drawer-revealing');
      }
    }

    if (openBtn) {
      openBtn.setAttribute('aria-expanded', String(!isMobileViewport()));
      openBtn.addEventListener('click', () => {
        if (isMobileViewport()) {
          setSidebarOpen(!(sidebar && sidebar.classList.contains('is-open')));
        } else if (workspaceBody) {
          const collapsed = workspaceBody.classList.toggle('is-sidebar-collapsed');
          openBtn.setAttribute('aria-expanded', String(!collapsed));
          if (!collapsed) {
            playDrawerReveal();
          } else if (sidebar) {
            sidebar.classList.remove('is-drawer-revealing');
          }
        }
      });
    }

    // Play initial Drawer Reveal when workspace shell mounts on desktop
    if (!isMobileViewport() && sidebar && !(workspaceBody && workspaceBody.classList.contains('is-sidebar-collapsed'))) {
      playDrawerReveal();
    }
    if (closeBtn) closeBtn.addEventListener('click', () => setSidebarOpen(false));
    if (backdrop) backdrop.addEventListener('click', () => setSidebarOpen(false));

    // Profile dropdown controls
    const menuBtn = document.getElementById('account-menu-btn');
    const dropdown = document.getElementById('account-dropdown');

    function setDropdownOpen(open) {
      if (!dropdown || !menuBtn) return;
      dropdown.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
    }

    if (menuBtn && dropdown) {
      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setDropdownOpen(dropdown.hidden);
      });
      document.addEventListener('click', (e) => {
        if (!dropdown.hidden && !dropdown.contains(e.target) && !menuBtn.contains(e.target)) {
          setDropdownOpen(false);
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        setDropdownOpen(false);
      }
    });

    // Logout buttons (sidebar + topbar dropdown)
    document.querySelectorAll('#sidebar-logout-btn, #topbar-logout-btn').forEach((btn) => {
      btn.addEventListener('click', handleLogout);
    });

    // Bind theme toggle button if theme.js loaded earlier
    if (window.LazyNotesTheme && typeof window.LazyNotesTheme.bindToggleButtons === 'function') {
      window.LazyNotesTheme.bindToggleButtons();
    }

    if (snapshot) {
      updateProfileUI(snapshot);
    }

    if (window.LazyNotesAuth && typeof window.LazyNotesAuth.subscribe === 'function') {
      window.LazyNotesAuth.subscribe((nextSnap) => {
        if (nextSnap && nextSnap.isAuthenticated) {
          updateProfileUI(nextSnap);
        }
      });
    }
  }

  window.LazyNotesShell = {
    mount,
    updateProfileUI,
    handleLogout
  };
})();
