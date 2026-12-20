/**
 * Lazy Notes — Reusable Glassmorphism Toast Notification System
 *
 * Features:
 * - Non-blocking bottom-right desktop / responsive mobile frosted glass toasts
 * - Status icons (success checkmark, error alert, info dot) built via SVG DOM
 * - Deduplication to prevent duplicate stacked toasts
 * - Auto-dismisses success/info in 3.5s; keeps errors visible longer (8s) with close button
 * - Optional mini Lazy Boo mascot badge (e.g. "Study material secured!" on PDF export)
 * - Strictly zero `innerHTML`
 */

(() => {
  'use strict';

  const activeMessages = new Set();

  function ensureContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container no-print';
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'false');
      document.body.appendChild(container);
    }
    return container;
  }

  function createStatusIcon(variant) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('glass-toast-icon');

    if (variant === 'success') {
      const poly = document.createElementNS(svgNS, 'polyline');
      poly.setAttribute('points', '20 6 9 17 4 12');
      svg.appendChild(poly);
    } else if (variant === 'error') {
      const c = document.createElementNS(svgNS, 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', '10');
      const l1 = document.createElementNS(svgNS, 'line');
      l1.setAttribute('x1', '12');
      l1.setAttribute('y1', '8');
      l1.setAttribute('x2', '12');
      l1.setAttribute('y2', '12');
      const l2 = document.createElementNS(svgNS, 'line');
      l2.setAttribute('x1', '12');
      l2.setAttribute('y1', '16');
      l2.setAttribute('x2', '12.01');
      l2.setAttribute('y2', '16');
      svg.append(c, l1, l2);
    } else {
      const c = document.createElementNS(svgNS, 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', '10');
      const l1 = document.createElementNS(svgNS, 'line');
      l1.setAttribute('x1', '12');
      l1.setAttribute('y1', '16');
      l1.setAttribute('x2', '12');
      l1.setAttribute('y2', '12');
      const l2 = document.createElementNS(svgNS, 'line');
      l2.setAttribute('x1', '12');
      l2.setAttribute('y1', '8');
      l2.setAttribute('x2', '12.01');
      l2.setAttribute('y2', '8');
      svg.append(c, l1, l2);
    }
    return svg;
  }

  function showToast(message, variantOrOptions = 'info', durationMs) {
    if (!message || typeof message !== 'string') return;
    const cleanMsg = message.trim();
    if (!cleanMsg) return;

    let variant = 'info';
    let ms = typeof durationMs === 'number' ? durationMs : 3600;
    let mascotSrc = '';

    if (typeof variantOrOptions === 'number') {
      ms = variantOrOptions;
    } else if (typeof variantOrOptions === 'string' && variantOrOptions.trim()) {
      variant = variantOrOptions.trim().toLowerCase();
    } else if (variantOrOptions && typeof variantOrOptions === 'object') {
      if (variantOrOptions.variant) variant = String(variantOrOptions.variant).toLowerCase();
      if (typeof variantOrOptions.durationMs === 'number') ms = variantOrOptions.durationMs;
      if (typeof variantOrOptions.mascotSrc === 'string') mascotSrc = variantOrOptions.mascotSrc;
    }

    if (variant === 'error' && typeof durationMs !== 'number') {
      ms = 8000;
    }

    // Deduplicate identical active toasts
    const dedupeKey = `${variant}:${cleanMsg}`;
    if (activeMessages.has(dedupeKey)) return;
    activeMessages.add(dedupeKey);

    const container = ensureContainer();
    // Cap max visible toasts to 3 to prevent crowding
    while (container.children.length >= 3) {
      container.firstElementChild.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast glass-toast is-toast-${variant}`;
    toast.setAttribute('role', variant === 'error' ? 'alert' : 'status');

    if (mascotSrc) {
      const img = document.createElement('img');
      img.src = mascotSrc;
      img.alt = '';
      img.width = 28;
      img.height = 28;
      img.className = 'glass-toast-mascot';
      img.setAttribute('aria-hidden', 'true');
      toast.appendChild(img);
    } else {
      toast.appendChild(createStatusIcon(variant));
    }

    const text = document.createElement('span');
    text.className = 'glass-toast-text';
    text.textContent = cleanMsg;
    toast.appendChild(text);

    let dismissed = false;
    let timerId = null;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      if (timerId) window.clearTimeout(timerId);
      activeMessages.delete(dedupeKey);
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 220);
    };

    if (variant === 'error') {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'glass-toast-close';
      closeBtn.setAttribute('aria-label', 'Dismiss notification');
      closeBtn.textContent = '\u00D7';
      closeBtn.addEventListener('click', dismiss);
      toast.appendChild(closeBtn);
    }

    container.appendChild(toast);
    timerId = window.setTimeout(dismiss, ms);
  }

  window.LazyNotesShowToast = showToast;
  window.LazyNotesToast = { show: showToast };
})();
