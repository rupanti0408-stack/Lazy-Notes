/**
 * Lazy Notes — Custom Internal Navigation Confirmation Guard
 *
 * Replaces native browser "Leave site?" popups for internal <a> navigation
 * with a glassmorphism confirmation modal featuring confused Lazy Boo.
 * Preserves native `beforeunload` protection ONLY while active generation
 * or genuine unsaved changes exist, and removes the listener when idle.
 *
 * Security notes:
 * - Zero innerHTML usage (DOM created via createElement + textContent).
 * - Zero localStorage / sessionStorage / indexedDB usage.
 */
(function () {
  'use strict';

  function samePage(path, current) {
    const normalize = value => value.replace(/\.html$/, '').replace(/\/index$/, '/');
    return normalize(path) === normalize(current);
  }

  const DEFAULT_COPY = {
    title: 'Leaving already?',
    description: 'Your notes are still being generated. Leaving this page may interrupt the process.',
    stayLabel: 'Stay here',
    leaveLabel: 'Leave anyway',
    mascotSrc: 'assets/images/boo-confused.png',
    mascotAlt: 'Confused Lazy Boo asking if you want to leave'
  };

  let guardFn = null;
  let beforeUnloadAttached = false;
  let bypassNextUnload = false;
  let clickListenerAttached = false;
  let pageShowListenerAttached = false;

  let isOpen = false;
  let activeResolver = null;
  let previouslyFocused = null;
  let closeTimer = null;

  let backdropEl = null;
  let dialogEl = null;
  let titleEl = null;
  let descEl = null;
  let stayBtnEl = null;
  let leaveBtnEl = null;
  let mascotEl = null;

  function ensureModal() {
    if (backdropEl) return;

    backdropEl = document.createElement('div');
    backdropEl.className = 'ln-nav-confirm-backdrop';
    backdropEl.setAttribute('aria-hidden', 'true');
    backdropEl.hidden = true;

    dialogEl = document.createElement('div');
    dialogEl.className = 'ln-nav-confirm-dialog';
    dialogEl.setAttribute('role', 'dialog');
    dialogEl.setAttribute('aria-modal', 'true');
    dialogEl.setAttribute('aria-labelledby', 'ln-nav-confirm-title');
    dialogEl.setAttribute('aria-describedby', 'ln-nav-confirm-desc');

    const mascotWrap = document.createElement('div');
    mascotWrap.className = 'ln-nav-confirm-mascot-wrap';

    mascotEl = document.createElement('img');
    mascotEl.className = 'ln-nav-confirm-mascot';
    mascotEl.src = DEFAULT_COPY.mascotSrc;
    mascotEl.alt = DEFAULT_COPY.mascotAlt;
    mascotEl.width = 82;
    mascotEl.height = 82;
    mascotEl.decoding = 'async';
    mascotWrap.appendChild(mascotEl);

    titleEl = document.createElement('h2');
    titleEl.id = 'ln-nav-confirm-title';
    titleEl.className = 'ln-nav-confirm-title';

    descEl = document.createElement('p');
    descEl.id = 'ln-nav-confirm-desc';
    descEl.className = 'ln-nav-confirm-desc';

    const actionsEl = document.createElement('div');
    actionsEl.className = 'ln-nav-confirm-actions';

    stayBtnEl = document.createElement('button');
    stayBtnEl.type = 'button';
    stayBtnEl.className = 'ln-nav-confirm-btn ln-nav-confirm-btn--primary';

    leaveBtnEl = document.createElement('button');
    leaveBtnEl.type = 'button';
    leaveBtnEl.className = 'ln-nav-confirm-btn ln-nav-confirm-btn--secondary';

    actionsEl.appendChild(stayBtnEl);
    actionsEl.appendChild(leaveBtnEl);

    dialogEl.appendChild(mascotWrap);
    dialogEl.appendChild(titleEl);
    dialogEl.appendChild(descEl);
    dialogEl.appendChild(actionsEl);
    backdropEl.appendChild(dialogEl);

    stayBtnEl.addEventListener('click', () => closeModal(false));
    leaveBtnEl.addEventListener('click', () => closeModal(true));

    backdropEl.addEventListener('click', (e) => {
      if (e.target === backdropEl) {
        closeModal(false);
      }
    });

    document.body.appendChild(backdropEl);
  }

  function handleKeydown(e) {
    if (!isOpen) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal(false);
      return;
    }

    if (e.key === 'Tab') {
      const focusables = [stayBtnEl, leaveBtnEl].filter(Boolean);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !dialogEl.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last || !dialogEl.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    }
  }

  function closeModal(confirmed) {
    if (!isOpen) return;
    isOpen = false;

    const resolver = activeResolver;
    activeResolver = null;

    document.removeEventListener('keydown', handleKeydown, true);

    if (backdropEl) {
      backdropEl.classList.remove('is-open');
      backdropEl.setAttribute('aria-hidden', 'true');
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        if (!isOpen && backdropEl) {
          backdropEl.hidden = true;
        }
      }, 240);
    }

    if (!confirmed && previouslyFocused && typeof previouslyFocused.focus === 'function') {
      try {
        previouslyFocused.focus();
      } catch (_err) {
        // Ignore focus errors if element was detached.
      }
    }
    previouslyFocused = null;

    if (typeof resolver === 'function') {
      resolver(Boolean(confirmed));
    }
  }

  function openConfirm(options) {
    // Prevent duplicate confirmation popups.
    if (isOpen) {
      return Promise.resolve(false);
    }

    ensureModal();
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }

    const opts = options || {};
    titleEl.textContent = opts.title || DEFAULT_COPY.title;
    descEl.textContent = opts.description || DEFAULT_COPY.description;
    stayBtnEl.textContent = opts.stayLabel || DEFAULT_COPY.stayLabel;
    leaveBtnEl.textContent = opts.leaveLabel || DEFAULT_COPY.leaveLabel;
    mascotEl.alt = opts.mascotAlt || DEFAULT_COPY.mascotAlt;

    previouslyFocused = document.activeElement;
    isOpen = true;

    backdropEl.hidden = false;
    backdropEl.setAttribute('aria-hidden', 'false');

    // Force layout so visibility & transition apply immediately, then focus Stay here.
    void backdropEl.offsetWidth;
    backdropEl.classList.add('is-open');
    stayBtnEl.focus({ preventScroll: true });

    window.requestAnimationFrame(() => {
      if (isOpen && stayBtnEl && document.activeElement !== stayBtnEl) {
        stayBtnEl.focus({ preventScroll: true });
      }
    });

    document.addEventListener('keydown', handleKeydown, true);

    return new Promise((resolve) => {
      activeResolver = resolve;
    });
  }

  function getActiveGuardState() {
    if (typeof guardFn !== 'function') return null;
    try {
      const result = guardFn();
      return result && typeof result === 'object' ? result : null;
    } catch (_err) {
      return null;
    }
  }

  function handleBeforeUnload(e) {
    if (bypassNextUnload) {
      bypassNextUnload = false;
      return;
    }
    if (!getActiveGuardState()) {
      return;
    }
    e.preventDefault();
    e.returnValue = '';
  }

  function syncBeforeUnload() {
    const shouldProtect = Boolean(getActiveGuardState()) && !bypassNextUnload;
    if (shouldProtect && !beforeUnloadAttached) {
      window.addEventListener('beforeunload', handleBeforeUnload);
      beforeUnloadAttached = true;
    } else if (!shouldProtect && beforeUnloadAttached) {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      beforeUnloadAttached = false;
    }
  }

  function resolveInternalHref(anchor) {
    if (!anchor) return null;
    if (anchor.hasAttribute('download')) return null;

    const target = (anchor.getAttribute('target') || '').trim().toLowerCase();
    if (target && target !== '_self') return null;

    const rawHref = (anchor.getAttribute('href') || '').trim();
    if (!rawHref || rawHref.startsWith('#')) return null;
    if (/^(?:mailto:|tel:|javascript:|data:|blob:)/i.test(rawHref)) return null;

    let resolved;
    try {
      resolved = new URL(anchor.href, window.location.href);
    } catch (_err) {
      return null;
    }

    if (resolved.origin !== window.location.origin) return null;
    if (
      samePage(resolved.pathname, window.location.pathname) &&
      resolved.search === window.location.search &&
      resolved.hash === window.location.hash
    ) {
      return null;
    }

    // Same-document hash jump does not unload the page.
    if (
      samePage(resolved.pathname, window.location.pathname) &&
      resolved.search === window.location.search &&
      resolved.hash
    ) {
      return null;
    }

    return resolved.href;
  }

  function handleDocumentClick(e) {
    if (e.defaultPrevented) return;
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

    const targetNode = e.target;
    if (!targetNode || typeof targetNode.closest !== 'function') return;

    const anchor = targetNode.closest('a[href]');
    if (!anchor) return;
    if (backdropEl && backdropEl.contains(anchor)) return;

    const destinationUrl = resolveInternalHref(anchor);
    if (!destinationUrl) return;

    const state = getActiveGuardState();
    if (!state) return;

    e.preventDefault();
    e.stopPropagation();

    if (isOpen) return;

    openConfirm(state).then((leaveConfirmed) => {
      if (leaveConfirmed) {
        allowNextNavigation();
        window.location.href = destinationUrl;
      }
    });
  }

  function allowNextNavigation() {
    bypassNextUnload = true;
    if (beforeUnloadAttached) {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      beforeUnloadAttached = false;
    }
  }

  function navigate(rawUrl) {
    let resolved;
    try {
      resolved = new URL(String(rawUrl || ''), window.location.href);
    } catch (_err) {
      return;
    }

    if (
      resolved.origin === window.location.origin &&
      samePage(resolved.pathname, window.location.pathname) &&
      resolved.search === window.location.search &&
      resolved.hash === window.location.hash
    ) {
      return;
    }

    const state = getActiveGuardState();
    if (!state || resolved.origin !== window.location.origin) {
      window.location.href = resolved.href;
      return;
    }

    if (isOpen) return;

    openConfirm(state).then((leaveConfirmed) => {
      if (leaveConfirmed) {
        allowNextNavigation();
        window.location.href = resolved.href;
      }
    });
  }

  function handlePageShow() {
    // Restore guard cleanly when returning via browser Back/Forward cache (bfcache).
    bypassNextUnload = false;
    syncBeforeUnload();
  }

  function register(fn) {
    guardFn = typeof fn === 'function' ? fn : null;
    bypassNextUnload = false;

    if (!clickListenerAttached) {
      document.addEventListener('click', handleDocumentClick, true);
      clickListenerAttached = true;
    }

    if (!pageShowListenerAttached) {
      window.addEventListener('pageshow', handlePageShow);
      pageShowListenerAttached = true;
    }

    syncBeforeUnload();
  }

  function unregister() {
    guardFn = null;
    bypassNextUnload = false;
    if (beforeUnloadAttached) {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      beforeUnloadAttached = false;
    }
    if (clickListenerAttached) {
      document.removeEventListener('click', handleDocumentClick, true);
      clickListenerAttached = false;
    }
    if (pageShowListenerAttached) {
      window.removeEventListener('pageshow', handlePageShow);
      pageShowListenerAttached = false;
    }
  }

  window.LazyNotesNavGuard = {
    register,
    unregister,
    confirm: openConfirm,
    navigate,
    syncBeforeUnload,
    allowNextNavigation
  };
})();
