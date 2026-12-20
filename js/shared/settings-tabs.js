/**
 * Lazy Notes — Account Settings Tab Switcher
 * Zero innerHTML, zero web storage, CSP-safe external script.
 */
(() => {
  'use strict';

  function initSettingsTabs() {
    const tablist = document.querySelector('.settings-tabs-bar');
    if (!tablist) return;

    const tabs = Array.from(tablist.querySelectorAll('[data-settings-tab]'));
    const panels = Array.from(document.querySelectorAll('[data-settings-panel]'));
    if (!tabs.length || !panels.length) return;

    function activateTab(tabName, moveFocus) {
      let matched = false;
      tabs.forEach((tab) => {
        const isActive = tab.getAttribute('data-settings-tab') === tabName;
        if (isActive) matched = true;
        tab.classList.toggle('is-active', isActive);
        tab.setAttribute('aria-selected', String(isActive));
        tab.setAttribute('tabindex', isActive ? '0' : '-1');
        if (isActive && moveFocus) tab.focus();
      });

      if (!matched && tabs[0]) {
        const fallback = tabs[0].getAttribute('data-settings-tab');
        if (fallback !== tabName) {
          activateTab(fallback, false);
        }
        return;
      }

      panels.forEach((panel) => {
        const isActive = panel.getAttribute('data-settings-panel') === tabName;
        panel.hidden = !isActive;
        if (isActive) {
          panel.classList.remove('is-panel-entering');
          void panel.offsetWidth;
          panel.classList.add('is-panel-entering');
        }
      });
    }

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => {
        activateTab(tab.getAttribute('data-settings-tab'), false);
      });

      tab.addEventListener('keydown', (e) => {
        let nextIdx = idx;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabs.length - 1;
        else return;

        e.preventDefault();
        activateTab(tabs[nextIdx].getAttribute('data-settings-tab'), true);
      });
    });

    const hash = (window.location.hash || '').replace('#', '').toLowerCase();
    const validInitial = tabs.some((t) => t.getAttribute('data-settings-tab') === hash)
      ? hash
      : 'profile';
    activateTab(validInitial, false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSettingsTabs);
  } else {
    initSettingsTabs();
  }
})();
