/**
 * Lazy Notes — Glassmorphism Command Palette (Ctrl+K / Cmd+K)
 *
 * Accessible keyboard-first navigation across all authenticated workspace pages.
 * Strictly DOM-safe (`createElement` + `textContent`, zero `innerHTML`, zero web storage).
 */

(() => {
  'use strict';

  function navigateSafely(url) {
    if (window.LazyNotesNavGuard && typeof window.LazyNotesNavGuard.navigate === 'function') {
      window.LazyNotesNavGuard.navigate(url);
    } else {
      window.location.href = url;
    }
  }

  const BASE_COMMANDS = [
    {
      id: 'generate',
      label: 'Generate New Study Notes',
      keywords: 'new youtube video create notes',
      shortcut: 'G',
      run: () => {
        navigateSafely('generate.html');
      }
    },
    {
      id: 'dashboard',
      label: 'Go to Dashboard',
      keywords: 'home overview stats quota',
      shortcut: 'D',
      run: () => {
        navigateSafely('dashboard.html');
      }
    },
    {
      id: 'my-notes',
      label: 'Open My Notes Library',
      keywords: 'saved library folders search',
      shortcut: 'N',
      run: () => {
        navigateSafely('my-notes.html');
      }
    },
    {
      id: 'favourites',
      label: 'Open Favourite Notes',
      keywords: 'starred bookmarks favourites',
      shortcut: 'F',
      run: () => {
        navigateSafely('favourites.html');
      }
    },
    {
      id: 'settings',
      label: 'Open Account Settings',
      keywords: 'profile password export account security',
      shortcut: 'S',
      run: () => {
        navigateSafely('settings.html');
      }
    },
    {
      id: 'theme',
      label: 'Toggle Light / Dark Mode',
      keywords: 'theme appearance dark light mercury',
      shortcut: 'T',
      run: () => {
        const toggle = document.getElementById('theme-toggle');
        if (toggle) toggle.click();
      }
    },
    {
      id: 'sidebar',
      label: 'Toggle User Panel Sidebar',
      keywords: 'menu hide show panel sidebar',
      shortcut: 'B',
      run: () => {
        const btn = document.getElementById('sidebar-open-btn');
        if (btn) btn.click();
      }
    }
  ];

  let overlayEl = null;
  let inputEl = null;
  let listEl = null;
  let activeIndex = 0;
  let visibleCommands = [];
  let previousFocus = null;

  function buildPaletteDom() {
    if (overlayEl) return;

    overlayEl = document.createElement('div');
    overlayEl.id = 'cmd-palette-overlay';
    overlayEl.className = 'cmd-palette-overlay no-print';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.setAttribute('aria-label', 'Command palette');
    overlayEl.hidden = true;

    const dialog = document.createElement('div');
    dialog.className = 'cmd-palette-dialog';

    const inputWrap = document.createElement('div');
    inputWrap.className = 'cmd-palette-input-wrap';

    inputEl = document.createElement('input');
    inputEl.type = 'search';
    inputEl.className = 'cmd-palette-input';
    inputEl.placeholder = 'Type a command or search saved notes...';
    inputEl.setAttribute('autocomplete', 'off');
    inputEl.setAttribute('aria-label', 'Filter commands');

    const escHint = document.createElement('kbd');
    escHint.className = 'cmd-palette-kbd';
    escHint.textContent = 'Esc';

    inputWrap.append(inputEl, escHint);

    listEl = document.createElement('div');
    listEl.className = 'cmd-palette-list';
    listEl.setAttribute('role', 'listbox');

    const footer = document.createElement('div');
    footer.className = 'cmd-palette-footer';
    footer.textContent = 'Use ↑ ↓ to navigate, Enter to run, Esc to close';

    dialog.append(inputWrap, listEl, footer);
    overlayEl.appendChild(dialog);
    document.body.appendChild(overlayEl);

    overlayEl.addEventListener('click', (e) => {
      if (e.target === overlayEl) closePalette();
    });

    inputEl.addEventListener('input', () => {
      activeIndex = 0;
      renderCommands(inputEl.value);
    });

    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (visibleCommands.length > 0) {
          activeIndex = (activeIndex + 1) % visibleCommands.length;
          updateActiveHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (visibleCommands.length > 0) {
          activeIndex = (activeIndex - 1 + visibleCommands.length) % visibleCommands.length;
          updateActiveHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const cmd = visibleCommands[activeIndex];
        if (cmd && typeof cmd.run === 'function') {
          closePalette();
          cmd.run();
        }
      }
    });
  }

  function updateActiveHighlight() {
    if (!listEl) return;
    const items = listEl.querySelectorAll('.cmd-palette-item');
    items.forEach((btn, idx) => {
      const active = idx === activeIndex;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-selected', String(active));
      if (active) btn.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderCommands(rawQuery) {
    if (!listEl) return;
    const q = String(rawQuery || '').trim().toLowerCase();
    listEl.replaceChildren();

    visibleCommands = BASE_COMMANDS.filter((cmd) => {
      if (!q) return true;
      return cmd.label.toLowerCase().includes(q) || cmd.keywords.toLowerCase().includes(q);
    });

    if (q.length >= 2) {
      visibleCommands.push({
        id: 'search-library',
        label: `Search My Notes for "${rawQuery.trim()}"`,
        keywords: q,
        shortcut: '↵',
        run: () => {
          navigateSafely(`my-notes.html?q=${encodeURIComponent(rawQuery.trim())}`);
        }
      });
    }

    if (visibleCommands.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cmd-palette-empty';
      empty.textContent = 'No matching commands found.';
      listEl.appendChild(empty);
      return;
    }

    visibleCommands.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmd-palette-item';
      btn.setAttribute('role', 'option');
      btn.classList.toggle('is-selected', idx === activeIndex);
      btn.setAttribute('aria-selected', String(idx === activeIndex));

      const label = document.createElement('span');
      label.textContent = cmd.label;

      const kbd = document.createElement('kbd');
      kbd.className = 'cmd-palette-kbd';
      kbd.textContent = cmd.shortcut;

      btn.append(label, kbd);
      btn.addEventListener('mouseenter', () => {
        activeIndex = idx;
        updateActiveHighlight();
      });
      btn.addEventListener('click', () => {
        closePalette();
        cmd.run();
      });
      listEl.appendChild(btn);
    });
  }

  function openPalette() {
    buildPaletteDom();
    if (!overlayEl || !inputEl) return;
    previousFocus = document.activeElement;
    activeIndex = 0;
    inputEl.value = '';
    renderCommands('');
    overlayEl.hidden = false;
    window.requestAnimationFrame(() => inputEl.focus());
  }

  function closePalette() {
    if (!overlayEl || overlayEl.hidden) return;
    overlayEl.hidden = true;
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
    previousFocus = null;
  }

  document.addEventListener('keydown', (e) => {
    const key = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 'k') {
      e.preventDefault();
      if (overlayEl && !overlayEl.hidden) closePalette();
      else openPalette();
    } else if (e.key === 'Escape' && overlayEl && !overlayEl.hidden) {
      e.preventDefault();
      closePalette();
    }
  });

  window.LazyNotesCommandPalette = {
    open: openPalette,
    close: closePalette
  };
})();
