/**
 * Lazy Notes — Accessible Mobile / Tablet Navigation Controller (<= 768px)
 * Zero innerHTML, zero web storage, CSP-safe external script.
 */
(() => {
  'use strict';

  function initMobileNav() {
    const toggleBtn = document.getElementById('ln-mobile-nav-toggle');
    const drawer = document.getElementById('ln-mobile-drawer');
    if (!toggleBtn || !drawer) return;

    const guestActions = document.getElementById('ln-mobile-guest-actions');
    const userActions = document.getElementById('ln-mobile-user-actions');

    const isOpen = () => toggleBtn.getAttribute('aria-expanded') === 'true';

    const setOpen = (open, restoreFocus = false) => {
      toggleBtn.setAttribute('aria-expanded', String(open));
      toggleBtn.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
      drawer.hidden = !open;
      drawer.classList.toggle('is-open', open);
      if (!open && restoreFocus) toggleBtn.focus();
    };

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(!isOpen());
    });

    drawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setOpen(false));
    });

    document.addEventListener('click', (e) => {
      if (!isOpen()) return;
      if (!drawer.contains(e.target) && !toggleBtn.contains(e.target)) {
        setOpen(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        e.preventDefault();
        setOpen(false, true);
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 768 && isOpen()) {
        setOpen(false);
      }
    });

    // Keep mobile actions synced with authentication state
    const syncAuth = (snapshot) => {
      const authed = Boolean(snapshot && snapshot.isAuthenticated);
      if (guestActions) guestActions.hidden = authed;
      if (userActions) userActions.hidden = !authed;
    };

    if (window.LazyNotesAuth && typeof window.LazyNotesAuth.subscribe === 'function') {
      window.LazyNotesAuth.subscribe(syncAuth);
      if (typeof window.LazyNotesAuth.getSnapshot === 'function') {
        syncAuth(window.LazyNotesAuth.getSnapshot());
      }
    }
  }

  function initInstantSectionNav() {
    const links = document.querySelectorAll(
      '.primary-nav a[href^="#"], .ln-mobile-links a[href^="#"], .floating-navbar .brand[href^="#"]'
    );
    if (!links.length) return;

    const desktopNavLinks = Array.from(document.querySelectorAll('.primary-nav a[href^="#"]'));
    const mobileNavLinks = Array.from(document.querySelectorAll('.ln-mobile-links a[href^="#"]'));
    const reduceMotion = () =>
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let activeFadeTimer = null;
    let lastFadedSection = null;

    function setActiveLink(hash) {
      desktopNavLinks.forEach((a) => {
        a.classList.toggle('is-active', a.getAttribute('href') === hash);
      });
      mobileNavLinks.forEach((a) => {
        a.classList.toggle('is-active', a.getAttribute('href') === hash);
      });
    }

    function jumpWithFade(hash) {
      const id = String(hash || '').replace(/^#/, '').trim();
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;

      // Jump directly to destination without scrolling across intermediate sections.
      const navOffset = id === 'home' ? 0 : 78;
      const top =
        id === 'home'
          ? 0
          : Math.max(0, Math.round(target.getBoundingClientRect().top + window.scrollY - navOffset));

      window.scrollTo({ top, behavior: 'instant' });
      setActiveLink(`#${id}`);

      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', `#${id}`);
      }

      // Ensure scroll-triggered children inside the target section are visible right away.
      target.querySelectorAll('.reveal-on-scroll').forEach((node) => {
        node.classList.add('is-visible');
      });

      if (reduceMotion()) return;

      if (activeFadeTimer) {
        window.clearTimeout(activeFadeTimer);
        activeFadeTimer = null;
      }
      if (lastFadedSection && lastFadedSection !== target) {
        lastFadedSection.classList.remove('ln-section-fade-in');
      }

      target.classList.remove('ln-section-fade-in');
      void target.offsetWidth;
      target.classList.add('ln-section-fade-in');
      lastFadedSection = target;

      activeFadeTimer = window.setTimeout(() => {
        target.classList.remove('ln-section-fade-in');
        activeFadeTimer = null;
      }, 480);
    }

    links.forEach((link) => {
      link.addEventListener('click', (e) => {
        const href = (link.getAttribute('href') || '').trim();
        if (!href.startsWith('#') || href.length < 2) return;
        const target = document.getElementById(href.slice(1));
        if (!target) return;
        e.preventDefault();
        jumpWithFade(href);
      });
    });
  }

  function initAll() {
    initMobileNav();
    initInstantSectionNav();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();

