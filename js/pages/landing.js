/**
 * Lazy Notes — Public Landing Page Controller (`index.html`)
 *
 * - Forwards fallback OAuth/Recovery URL callbacks cleanly to `auth-callback.html` / `reset-password.html`.
 * - Updates "Get Started" CTAs to point authenticated users straight to `generate.html`
 *   and unauthenticated users to `auth.html#signup`.
 * - Drives subtle IntersectionObserver scroll-reveal animations (respecting prefers-reduced-motion).
 */

(() => {
  'use strict';

  function bindMobileMenu() {
    const toggle = document.getElementById('mobile-menu-toggle');
    const nav = document.getElementById('mobile-nav');
    if (!toggle || !nav) return;

    toggle.addEventListener('click', () => {
      const open = nav.hidden;
      nav.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    });

    nav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        nav.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  function initHeroEntrance() {
    const heroSection = document.getElementById('home');
    if (!heroSection) return;

    // Split "Lazy Notes." into individual blur-fade letter spans via pure DOM API (zero innerHTML)
    const titleEl = document.getElementById('hero-heading');
    if (titleEl && !titleEl.dataset.splitDone) {
      titleEl.dataset.splitDone = '1';
      const raw = (titleEl.textContent || '').trim();
      if (raw) {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < raw.length; i += 1) {
          const ch = document.createElement('span');
          ch.className = 'hero-split-char';
          ch.setAttribute('aria-hidden', 'true');
          ch.style.setProperty('--ci', String(i));
          ch.textContent = raw[i] === ' ' ? '\u00A0' : raw[i];
          frag.appendChild(ch);
        }
        titleEl.replaceChildren(frag);
      }
    }

    const motionQuery =
      window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    if ((motionQuery && motionQuery.matches) || typeof IntersectionObserver !== 'function') {
      heroSection.classList.add('is-hero-visible');
      return;
    }

    let isHeroVisible = false;
    let rafOuter = null;
    let rafInner = null;

    function cancelPendingReveal() {
      if (rafOuter !== null) {
        window.cancelAnimationFrame(rafOuter);
        rafOuter = null;
      }
      if (rafInner !== null) {
        window.cancelAnimationFrame(rafInner);
        rafInner = null;
      }
    }

    function playEntrance() {
      if (isHeroVisible) return;
      isHeroVisible = true;
      cancelPendingReveal();
      heroSection.classList.remove('is-hero-visible');
      void heroSection.offsetWidth;
      rafOuter = window.requestAnimationFrame(() => {
        rafOuter = null;
        if (isHeroVisible) {
          heroSection.classList.add('is-hero-visible');
        }
      });
    }

    function resetEntrance() {
      if (!isHeroVisible && !heroSection.classList.contains('is-hero-visible')) return;
      isHeroVisible = false;
      cancelPendingReveal();
      heroSection.classList.remove('is-hero-visible');
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.target !== heroSection) return;
          heroSection.classList.toggle('is-offscreen', !entry.isIntersecting);
          if (!entry.isIntersecting && entry.intersectionRatio === 0) {
            resetEntrance();
          } else if (
            entry.isIntersecting &&
            (entry.intersectionRatio >= 0.12 || entry.boundingClientRect.top >= -40)
          ) {
            playEntrance();
          }
        });
      },
      { threshold: [0, 0.12] }
    );

    observer.observe(heroSection);

    if (motionQuery && typeof motionQuery.addEventListener === 'function') {
      motionQuery.addEventListener('change', (e) => {
        if (e.matches) {
          observer.disconnect();
          cancelPendingReveal();
          isHeroVisible = true;
          heroSection.classList.add('is-hero-visible');
        }
      });
    }
  }

  function initMascotTilt() {
    const heroSection = document.getElementById('home');
    const tiltEl = document.getElementById('hero-mascot-tilt');
    if (!heroSection || !tiltEl) return;

    const reduceMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer =
      window.matchMedia && window.matchMedia('(pointer: fine)').matches;
    if (reduceMotion || !finePointer) return;

    let rafId = null;
    let targetX = 0;
    let targetY = 0;

    function applyTilt() {
      rafId = null;
      tiltEl.style.transform = `perspective(900px) rotateX(${targetX.toFixed(2)}deg) rotateY(${targetY.toFixed(2)}deg)`;
    }

    heroSection.addEventListener(
      'pointermove',
      (e) => {
        if (!heroSection.classList.contains('is-hero-visible')) return;
        const rect = heroSection.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        targetY = Math.max(-7, Math.min(7, nx * 13));
        targetX = Math.max(-6, Math.min(6, -ny * 11));
        if (rafId === null) {
          rafId = window.requestAnimationFrame(applyTilt);
        }
      },
      { passive: true }
    );

    heroSection.addEventListener(
      'pointerleave',
      () => {
        targetX = 0;
        targetY = 0;
        if (rafId === null) {
          rafId = window.requestAnimationFrame(applyTilt);
        }
      },
      { passive: true }
    );
  }

  function initSectionMascots() {
    const figures = document.querySelectorAll('[data-section-mascot]');
    if (!figures.length) return;

    const reduceMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof IntersectionObserver !== 'function') {
      figures.forEach((fig) => fig.classList.add('is-mascot-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting && entry.intersectionRatio === 0) {
            entry.target.classList.remove('is-mascot-visible');
          } else if (entry.isIntersecting && entry.intersectionRatio >= 0.14) {
            entry.target.classList.add('is-mascot-visible');
          }
        });
      },
      { threshold: [0, 0.14] }
    );

    figures.forEach((fig) => observer.observe(fig));
  }

  function initScrollReveals() {
    const nodes = document.querySelectorAll('.reveal-on-scroll');
    if (!nodes.length) return;

    const reduceMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof IntersectionObserver !== 'function') {
      nodes.forEach((n) => n.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );

    nodes.forEach((n) => observer.observe(n));
  }

  function applyAuthAwareLinks(isAuthenticated) {
    const guestNav = document.getElementById('landing-nav-guest');
    const userNav = document.getElementById('landing-nav-user');
    const heroLoginBtn = document.getElementById('hero-login-btn');
    const mobileLogin = document.getElementById('mobile-login-link');
    const mobileStarted = document.getElementById('mobile-started-link');

    if (guestNav) guestNav.hidden = isAuthenticated;
    if (userNav) userNav.hidden = !isAuthenticated;

    document.querySelectorAll('[data-get-started-link]').forEach((link) => {
      link.setAttribute('href', isAuthenticated ? 'generate.html' : 'auth.html#signup');
    });

    document.querySelectorAll('[data-footer-cta-link]').forEach((link) => {
      link.setAttribute('href', isAuthenticated ? 'generate.html' : '#try-free');
    });

    document.querySelectorAll('.hero-cta-1').forEach((link) => {
      link.setAttribute('href', isAuthenticated ? 'generate.html' : '#try-free');
    });

    if (heroLoginBtn) {
      if (isAuthenticated) {
        heroLoginBtn.setAttribute('href', 'my-notes.html');
        heroLoginBtn.textContent = 'View My Notes';
      } else {
        heroLoginBtn.setAttribute('href', 'auth.html#login');
        heroLoginBtn.textContent = 'Login';
      }
    }

    if (mobileLogin) mobileLogin.hidden = isAuthenticated;
    if (mobileStarted) {
      mobileStarted.setAttribute('href', isAuthenticated ? 'generate.html' : 'auth.html#signup');
      mobileStarted.textContent = isAuthenticated ? 'Open Workspace' : 'Get Started';
    }

    // Hide the guest 1-note trial panel when the user is already authenticated
    const guestSection = document.getElementById('try-free');
    if (guestSection) guestSection.hidden = isAuthenticated;
  }

  function initGuestGenerator() {
    const form = document.getElementById('guest-generator-form');
    const urlInput = document.getElementById('guest-url-input');
    const pasteBtn = document.getElementById('guest-paste-btn');
    const genBtn = document.getElementById('guest-generate-btn');
    const errorEl = document.getElementById('guest-error');
    const procBox = document.getElementById('guest-processing');
    const limitBanner = document.getElementById('guest-limit-banner');
    const outputEl = document.getElementById('guest-output');
    const pdfBtn = document.getElementById('guest-download-pdf-btn');
    if (!form || !urlInput || !genBtn) return;

    const ALLOWED_HOSTS = new Set([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtu.be',
      'www.youtu.be'
    ]);
    let isRunning = false;
    let guestBundle = null;

    function isSafeYtUrl(raw) {
      try {
        const u = new URL(String(raw || '').trim());
        return (u.protocol === 'https:' || u.protocol === 'http:') && ALLOWED_HOSTS.has(u.hostname.toLowerCase());
      } catch {
        return false;
      }
    }

    function showError(msg) {
      if (!errorEl) return;
      errorEl.textContent = msg;
      errorEl.hidden = false;
    }

    function clearError() {
      if (!errorEl) return;
      errorEl.textContent = '';
      errorEl.hidden = true;
    }

    function lockGuestForm() {
      form.hidden = true;
      if (limitBanner) limitBanner.hidden = false;
    }

    function renderGuestNotes(bundle) {
      guestBundle = bundle;
      const { meta, notes } = bundle;

      const thumb = document.getElementById('guest-video-thumb');
      const dur = document.getElementById('guest-video-duration');
      const chan = document.getElementById('guest-video-channel');
      const title = document.getElementById('guest-video-title');
      const overview = document.getElementById('guest-note-overview');
      const summary = document.getElementById('guest-note-summary');
      const topicsEl = document.getElementById('guest-note-topics');
      const takeawaysEl = document.getElementById('guest-note-takeaways');
      const tsEl = document.getElementById('guest-note-timestamps');

      if (thumb) {
        thumb.src = meta.thumbnailUrl && /^https:\/\//i.test(meta.thumbnailUrl)
          ? meta.thumbnailUrl
          : 'assets/images/fallback-thumb.svg';
        thumb.onerror = () => {
          thumb.onerror = null;
          thumb.src = 'assets/images/fallback-thumb.svg';
        };
      }
      if (dur) dur.textContent = meta.formattedDuration || '00:00';
      if (chan) chan.textContent = meta.channel || 'YouTube';
      if (title) title.textContent = meta.title || 'Generated Study Notes';
      if (overview) overview.textContent = notes.overview || '';
      if (summary) summary.textContent = notes.summary || '';

      const fmt = window.LazyNotesFormatter || null;

      if (topicsEl) {
        topicsEl.replaceChildren();
        topicsEl.classList.add('nb-sheet');
        (notes.topics || []).forEach((topic, idx) => {
          const details = document.createElement('details');
          details.className = 'topic-accordion nb-chapter';
          details.open = idx < 2;

          const sum = document.createElement('summary');
          const numBadge = document.createElement('span');
          numBadge.className = 'nb-chapter-num';
          numBadge.textContent = String(idx + 1);
          const titleSpan = document.createElement('span');
          titleSpan.className = 'nb-chapter-title';
          titleSpan.textContent = topic.heading || 'Topic';
          sum.append(numBadge, titleSpan);
          details.appendChild(sum);

          const body = document.createElement('div');
          body.className = 'topic-accordion-body nb-chapter-body';
          if (topic.summary) {
            const p = document.createElement('p');
            p.className = 'nb-summary';
            if (fmt) fmt.appendRichStudyText(p, topic.summary);
            else p.textContent = topic.summary;
            body.appendChild(p);
          }
          if (Array.isArray(topic.bullets) && topic.bullets.length) {
            const ul = document.createElement('ul');
            ul.className = 'nb-bullet-list';
            topic.bullets.forEach((b) => {
              const bText = String(b || '').trim();
              if (!bText) return;
              if (fmt && fmt.isFormulaLine(bText)) {
                const li = document.createElement('li');
                li.className = 'nb-formula-li';
                li.appendChild(fmt.createFormulaBox(bText));
                ul.appendChild(li);
              } else {
                const li = document.createElement('li');
                if (fmt) fmt.appendRichStudyText(li, bText, { highlightLeadTerm: true });
                else li.textContent = bText;
                ul.appendChild(li);
              }
            });
            body.appendChild(ul);
          }
          if (Array.isArray(topic.formulas) && topic.formulas.length) {
            topic.formulas.forEach((rawF) => {
              const fText = String(rawF || '').trim();
              if (!fText) return;
              if (fmt) body.appendChild(fmt.createFormulaBox(fText));
            });
          }
          if (Array.isArray(topic.examples) && topic.examples.length) {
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
              if (fmt) fmt.appendRichStudyText(content, exText, { highlightLeadTerm: true });
              else content.textContent = exText;
              exBox.append(badge, content);
              body.appendChild(exBox);
            });
          }
          details.appendChild(body);
          topicsEl.appendChild(details);
        });
      }

      if (takeawaysEl) {
        takeawaysEl.replaceChildren();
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
          takeawaysEl.appendChild(li);
        });
      }

      if (tsEl) {
        tsEl.replaceChildren();
        (notes.importantTimestamps || []).forEach((ts) => {
          const synced =
            window.LazyNotesTimestamps &&
            typeof window.LazyNotesTimestamps.normalizeTimestampEntry === 'function'
              ? window.LazyNotesTimestamps.normalizeTimestampEntry(ts, meta)
              : {
                  formattedTime: ts.formattedTime || '00:00',
                  youtubeUrl: isSafeYtUrl(ts.youtubeUrl) ? ts.youtubeUrl : '#'
                };
          const link = document.createElement('a');
          link.className = 'timeline-item';
          link.href = isSafeYtUrl(synced.youtubeUrl) ? synced.youtubeUrl : '#';
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          const badge = document.createElement('span');
          badge.className = 'timeline-badge';
          badge.textContent = synced.formattedTime;
          const text = document.createElement('span');
          text.textContent = ts.topic || 'Key Moment';
          link.append(badge, text);
          tsEl.appendChild(link);
        });
      }

      if (outputEl) outputEl.hidden = false;
    }

    const wsSection = document.getElementById('try-free');
    const wsSpeech = document.getElementById('fj-ws-speech');
    const wsBooImg = document.getElementById('fj-ws-boo-img');
    const flyDoc = document.getElementById('fj-fly-doc');
    const validCheck = document.getElementById('fj-url-valid-check');

    const WS_STATES = {
      idle: { img: 'assets/images/boo-thumbs-up.png', alt: 'Lazy Boo giving a thumbs-up, ready for a YouTube link', text: 'Got a lecture? Hand it over!' },
      focus: { img: 'assets/images/boo-thumbs-up.png', alt: 'Lazy Boo listening attentively for your YouTube link', text: "I'm listening!" },
      valid: { img: 'assets/images/boo-thumbs-up.png', alt: 'Lazy Boo giving a thumbs-up for a valid link', text: "Let's turn this into notes!" },
      working: { img: 'assets/images/hero-ghost-mascot.png', alt: 'Lazy Boo working on your study notes', text: 'Working on your notes...' },
      success: { img: 'assets/images/ghost-workflow.png', alt: 'Happy Lazy Boo celebrating your finished notebook', text: 'Less watching, more learning!' },
      error: { img: 'assets/images/boo-confused.png', alt: 'Confused Lazy Boo asking you to check the link', text: "Hmm, let's check that link." },
      quota: { img: 'assets/images/ghost-about.png', alt: 'Lazy Boo inviting you to create your free study account', text: 'Ready for your own study space?' }
    };

    function setWorkstationState(state) {
      if (!wsSection) return;
      const cfg = WS_STATES[state] || WS_STATES.idle;
      wsSection.setAttribute('data-ws-state', state);
      if (wsSpeech) wsSpeech.textContent = cfg.text;
      if (wsBooImg) {
        if (wsBooImg.getAttribute('src') !== cfg.img) {
          wsBooImg.setAttribute('src', cfg.img);
        }
        if (cfg.alt) wsBooImg.setAttribute('alt', cfg.alt);
      }
      if (validCheck) {
        validCheck.classList.toggle('is-valid', state === 'valid' || state === 'working' || state === 'success');
      }
    }

    function triggerFlyDoc() {
      if (!flyDoc) return;
      const reduced =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) return;
      flyDoc.classList.remove('is-flying');
      void flyDoc.offsetWidth;
      flyDoc.classList.add('is-flying');
    }

    urlInput.addEventListener('focus', () => {
      if (!isRunning && wsSection && wsSection.getAttribute('data-ws-state') !== 'success' && wsSection.getAttribute('data-ws-state') !== 'quota') {
        setWorkstationState('focus');
      }
    });

    urlInput.addEventListener('blur', () => {
      if (!isRunning && wsSection && wsSection.getAttribute('data-ws-state') === 'focus') {
        setWorkstationState('idle');
      }
    });

    urlInput.addEventListener('paste', () => {
      triggerFlyDoc();
      clearError();
      if (validCheck) validCheck.classList.remove('is-valid');
    });

    urlInput.addEventListener('input', () => {
      if (validCheck) validCheck.classList.remove('is-valid');
    });

    if (pasteBtn) {
      pasteBtn.addEventListener('click', async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text && text.trim()) {
            urlInput.value = text.trim();
            clearError();
            triggerFlyDoc();
            urlInput.focus();
          }
        } catch {
          showError('Clipboard access blocked. Paste directly using Ctrl+V.');
        }
      });
    }

    if (pdfBtn) {
      pdfBtn.addEventListener('click', () => {
        if (guestBundle && window.LazyNotesPDF && typeof window.LazyNotesPDF.downloadStudyNotesPDF === 'function') {
          try {
            window.LazyNotesPDF.downloadStudyNotesPDF(guestBundle);
          } catch (err) {
            showError((err && err.message) || 'Could not start PDF export.');
          }
        }
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isRunning) return;
      clearError();

      const rawUrl = urlInput.value.trim();
      if (!rawUrl || !isSafeYtUrl(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`)) {
        showError('Please paste a valid YouTube video URL (youtube.com or youtu.be).');
        setWorkstationState('error');
        return;
      }

      isRunning = true;
      genBtn.disabled = true;
      setWorkstationState('working');
      if (procBox) procBox.hidden = false;

      try {
        const remote = await window.LazyNotesBackend.validateYouTubeUrlRemote(rawUrl);
        if (!remote || !remote.valid) {
          showError((remote && remote.error) || 'Please enter a valid YouTube URL.');
          setWorkstationState('error');
          return;
        }
        setWorkstationState('valid');
        const data = await window.LazyNotesBackend.generateGuestStudyNotes(
          remote.canonicalUrl || rawUrl
        );
        renderGuestNotes({ meta: data.meta, notes: data.notes });
        setWorkstationState('success');
        lockGuestForm();
      } catch (err) {
        if (err && err.code === 'GUEST_LIMIT_REACHED') {
          setWorkstationState('quota');
          lockGuestForm();
          return;
        }
        const isTooLong = err && err.code === 'VIDEO_TOO_LONG';
        const msg = isTooLong
          ? (err && err.message) || 'This video is a little too long for guest mode! Please choose a video under or equal to 2 hours, or sign in for up to 3 hours.'
          : err && typeof err.message === 'string' && err.message.trim()
            ? err.message.trim()
            : 'Could not generate study notes right now. Please try again in a moment.';
        showError(msg);
        setWorkstationState('error');
        if (isTooLong && typeof window.LazyNotesShowToast === 'function') {
          window.LazyNotesShowToast(msg, {
            variant: 'error',
            mascotSrc: 'assets/images/boo-confused.png',
            durationMs: 6000
          });
        }
      } finally {
        isRunning = false;
        genBtn.disabled = false;
        if (procBox) procBox.hidden = true;
      }
    });
  }

  function initStoryNavbar() {
    const wrap = document.getElementById('floating-nav-wrap');
    const navList = document.querySelector('.primary-nav .nav-list');
    const links = Array.from(document.querySelectorAll('.primary-nav .nav-link[href^="#"]'));
    if (wrap) {
      const onScroll = () => wrap.classList.toggle('is-compact', window.scrollY > 36);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
    }
    if (!links.length) return;

    // Tab Pill Glide Indicator (glides smoothly on click/tap, hover, and scroll spy)
    let pill = null;
    if (navList) {
      pill = navList.querySelector('.nav-glide-pill');
      if (!pill) {
        pill = document.createElement('span');
        pill.className = 'nav-glide-pill';
        pill.setAttribute('aria-hidden', 'true');
        navList.prepend(pill);
      }
      navList.classList.add('has-glide-pill');
    }

    function getActiveLink() {
      return links.find((a) => a.classList.contains('is-active')) || links[0];
    }

    function movePillTo(targetLink, instant) {
      if (!pill || !navList || !targetLink) return;
      const listRect = navList.getBoundingClientRect();
      const linkRect = targetLink.getBoundingClientRect();
      if (!linkRect.width || !linkRect.height) return;

      const x = linkRect.left - listRect.left;
      const y = linkRect.top - listRect.top;
      if (instant) pill.classList.add('is-instant');
      pill.style.width = `${linkRect.width.toFixed(1)}px`;
      pill.style.height = `${linkRect.height.toFixed(1)}px`;
      pill.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      pill.classList.add('is-ready');
      if (instant) {
        void pill.offsetWidth;
        pill.classList.remove('is-instant');
      }
    }

    function setActiveLink(targetLink) {
      links.forEach((a) => a.classList.toggle('is-active', a === targetLink));
      movePillTo(targetLink, false);
    }

    links.forEach((link) => {
      link.addEventListener('click', () => setActiveLink(link));
      link.addEventListener('mouseenter', () => movePillTo(link, false));
      link.addEventListener('focus', () => movePillTo(link, false));
    });

    if (navList) {
      navList.addEventListener('mouseleave', () => movePillTo(getActiveLink(), false));
      navList.addEventListener('focusout', (e) => {
        if (!navList.contains(e.relatedTarget)) {
          movePillTo(getActiveLink(), false);
        }
      });
    }

    window.addEventListener('resize', () => movePillTo(getActiveLink(), true), { passive: true });
    window.requestAnimationFrame(() => movePillTo(getActiveLink(), true));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => movePillTo(getActiveLink(), true));
    }

    if (typeof IntersectionObserver !== 'function') return;
    const sections = links
      .map((a) => document.querySelector(a.getAttribute('href')))
      .filter(Boolean);
    const spy = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = `#${entry.target.id}`;
          const matched = links.find((a) => a.getAttribute('href') === id);
          if (matched) setActiveLink(matched);
        });
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0.01 }
    );
    sections.forEach((sec) => spy.observe(sec));
  }

  function initStoryReveals() {
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const revealEls = Array.from(document.querySelectorAll('[data-story-reveal]'));
    if (reduced || typeof IntersectionObserver !== 'function') {
      revealEls.forEach((el) => el.classList.add('is-visible'));
    } else {
      const revObs = new IntersectionObserver(
        (entries, obs) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              obs.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
      );
      revealEls.forEach((el) => revObs.observe(el));
    }

    // Note: #home hero visibility & offscreen state are managed by initHeroEntrance()
  }

  function initHowItWorksStaircase() {
    const section = document.getElementById('how-it-works');
    const track = document.getElementById('hiw-scroll-track');
    const stage = document.getElementById('hiw-stage');
    const actor = document.getElementById('hiw-boo-actor');
    if (!section || !track || !stage || !actor) return;

    const anchors = [0, 1, 2, 3].map((idx) =>
      stage.querySelector(`[data-boo-anchor="${idx}"]`)
    );
    const blocks = [1, 2, 3].map((idx) =>
      stage.querySelector(`[data-hiw-block="${idx}"]`)
    );
    const cards = [1, 2, 3].map((idx) =>
      section.querySelector(`[data-hiw-card="${idx}"]`)
    );
    const jumpBtns = Array.from(section.querySelectorAll('[data-hiw-jump]'));

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const range = (p, a, b) => clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

    const motionQuery =
      window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const isReduced = () => Boolean(motionQuery && motionQuery.matches);

    let coords = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 }
    ];

    // Walk offsetParent to measure final resting layout coordinates (immune to emergence transforms)
    function getOffsetRelativeTo(el, root) {
      let left = 0;
      let top = 0;
      let cur = el;
      while (cur && cur !== root) {
        left += cur.offsetLeft || 0;
        top += cur.offsetTop || 0;
        cur = cur.offsetParent;
      }
      if (cur !== root) {
        const er = el.getBoundingClientRect();
        const rr = root.getBoundingClientRect();
        return { left: er.left - rr.left, top: er.top - rr.top, width: er.width, height: er.height };
      }
      return { left, top, width: el.offsetWidth, height: el.offsetHeight };
    }

    function measureAnchors() {
      const actorW = actor.offsetWidth || 104;
      const actorH = actor.offsetHeight || 108;

      anchors.forEach((el, idx) => {
        if (!el) return;
        const box = getOffsetRelativeTo(el, stage);
        const cx = box.left + box.width / 2;
        // Rest Lazy Boo's base directly on the landing surface
        const surfaceY = idx === 0 ? box.top + box.height : box.top + box.height * 0.55;
        coords[idx] = {
          x: cx - actorW / 2,
          y: surfaceY - actorH + 6
        };
      });
    }

    const booImg = actor.querySelector('.hiw-boo-img');
    const BOO_POSES = {
      0: 'assets/images/hero-ghost-mascot.png',
      1: 'assets/images/hero-ghost-mascot.png',
      2: 'assets/images/boo-detective.png',
      3: 'assets/images/ghost-workflow.png'
    };

    // Preload Step 2 & Step 3 poses so mid-air pose swaps are instantaneous with zero flicker
    ['assets/images/boo-detective.png', 'assets/images/ghost-workflow.png'].forEach((src) => {
      const preload = new Image();
      preload.src = src;
    });

    function setBooPoseImage(stepIdx) {
      if (!booImg) return;
      const nextSrc = BOO_POSES[stepIdx] || BOO_POSES[0];
      if (booImg.getAttribute('src') !== nextSrc) {
        booImg.setAttribute('src', nextSrc);
      }
    }

    let currentStep = 0;
    let targetStep = 0;
    let hopAnim = null; // { fromX, fromY, toX, toY, arc, startTime, duration, toStep, dir, swapped }
    let hopRafId = null;

    function setBooPose(x, y, sx, sy, rot, shadowScale, shadowOpacity, hopping) {
      actor.style.setProperty('--boo-x', `${x.toFixed(1)}px`);
      actor.style.setProperty('--boo-y', `${y.toFixed(1)}px`);
      actor.style.setProperty('--boo-sx', sx.toFixed(3));
      actor.style.setProperty('--boo-sy', sy.toFixed(3));
      actor.style.setProperty('--boo-rot', `${rot.toFixed(2)}deg`);
      actor.style.setProperty('--boo-shadow-scale', shadowScale.toFixed(3));
      actor.style.setProperty('--boo-shadow-opacity', shadowOpacity.toFixed(3));
      section.classList.toggle('is-hopping', hopping);
    }

    function snapBooToStep(stepIdx) {
      const c = coords[stepIdx] || coords[0];
      setBooPoseImage(stepIdx);
      setBooPose(c.x, c.y, 1, 1, 0, 1, 0.65, false);
    }

    function stepHopAnimation(now) {
      hopRafId = null;
      if (!hopAnim) return;
      const rawT = clamp((now - hopAnim.startTime) / hopAnim.duration, 0, 1);
      const t = easeInOut(rawT);
      const air = Math.sin(rawT * Math.PI);
      const x = hopAnim.fromX + (hopAnim.toX - hopAnim.fromX) * t;
      const y = hopAnim.fromY + (hopAnim.toY - hopAnim.fromY) * t - air * hopAnim.arc;

      // Swap mascot pose cleanly at the mid-air peak of the jump
      if (!hopAnim.swapped && rawT >= 0.45) {
        hopAnim.swapped = true;
        setBooPoseImage(hopAnim.toStep);
      }

      let sx = 1;
      let sy = 1;
      if (rawT < 0.14 || rawT > 0.86) {
        sx = 1.05;
        sy = 0.95;
      } else {
        sx = 1 - air * 0.04;
        sy = 1 + air * 0.045;
      }
      const rot = (rawT < 0.5 ? -1 : 1) * air * 4.5 * hopAnim.dir;
      const shadowScale = 1 - air * 0.36;
      const shadowOpacity = 0.65 - air * 0.34;

      if (rawT < 1) {
        setBooPose(x, y, sx, sy, rot, shadowScale, shadowOpacity, true);
        hopRafId = window.requestAnimationFrame(stepHopAnimation);
      } else {
        currentStep = hopAnim.toStep;
        hopAnim = null;
        snapBooToStep(currentStep);
        // If user scrolled further while Boo was mid-hop, immediately chain to next step
        if (currentStep !== targetStep) {
          startHopTo(targetStep);
        }
      }
    }

    function startHopTo(nextStep) {
      const fromCoord = coords[currentStep] || coords[0];
      const toCoord = coords[nextStep] || coords[0];
      const stepsDelta = Math.abs(nextStep - currentStep);
      hopAnim = {
        fromX: fromCoord.x,
        fromY: fromCoord.y,
        toX: toCoord.x,
        toY: toCoord.y,
        toStep: nextStep,
        dir: nextStep >= currentStep ? 1 : -1,
        arc: stepsDelta > 1 ? 74 : nextStep === 1 || currentStep === 1 ? 52 : 62,
        startTime: performance.now(),
        duration: stepsDelta > 1 ? 460 : 390,
        swapped: false
      };
      if (hopRafId === null) {
        hopRafId = window.requestAnimationFrame(stepHopAnimation);
      }
    }

    function applyProgress(p) {
      section.style.setProperty('--hiw-progress', p.toFixed(4));

      // 1. Staircase steps emerge FIRST
      const rev1 = easeOut(range(p, 0.06, 0.20));
      const rev2 = easeOut(range(p, 0.36, 0.50));
      const rev3 = easeOut(range(p, 0.66, 0.80));

      section.style.setProperty('--hiw-rev1', rev1.toFixed(4));
      section.style.setProperty('--hiw-rev2', rev2.toFixed(4));
      section.style.setProperty('--hiw-rev3', rev3.toFixed(4));

      // 2. As soon as each staircase step finishes appearing, Lazy Boo immediately hops onto it (never hangs mid-air)
      const nextStep = p >= 0.80 ? 3 : p >= 0.50 ? 2 : p >= 0.20 ? 1 : 0;
      if (nextStep !== targetStep) {
        targetStep = nextStep;
        if (!hopAnim && currentStep !== targetStep) {
          startHopTo(targetStep);
        }
      } else if (!hopAnim) {
        snapBooToStep(currentStep);
      }

      // 3. Text cards appear strictly AFTER their staircase step appears & Boo jumps onto it
      const topCard = p >= 0.83 ? 3 : p >= 0.53 ? 2 : p >= 0.23 ? 1 : 0;
      section.setAttribute('data-active-step', String(topCard));
      section.classList.toggle('is-finale', p >= 0.90);

      cards.forEach((cardEl, idx) => {
        if (!cardEl) return;
        const num = idx + 1;
        const revealed = num <= topCard;
        const depth = topCard - num;
        cardEl.classList.toggle('is-revealed', revealed);
        cardEl.classList.toggle('is-active', revealed && depth === 0);
        cardEl.classList.toggle('is-back-1', revealed && depth === 1);
        cardEl.classList.toggle('is-back-2', revealed && depth === 2);
      });

      blocks.forEach((blockEl, idx) => {
        if (!blockEl) return;
        const num = idx + 1;
        blockEl.classList.toggle('is-active', nextStep === num);
      });

      jumpBtns.forEach((btn) => {
        const num = Number(btn.getAttribute('data-hiw-jump') || 0);
        const active = topCard === num;
        btn.classList.toggle('is-active', active);
        btn.classList.toggle('is-done', topCard > num);
        btn.setAttribute('aria-selected', String(active));
      });
    }

    function computeScrollProgress() {
      const rect = track.getBoundingClientRect();
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      const topOffset = window.innerWidth < 960 ? 66 : 72;
      return clamp((topOffset - rect.top) / scrollable, 0, 1);
    }

    // Reduced-motion static fallback (all 3 steps & full staircase visible)
    if (isReduced()) {
      measureAnchors();
      currentStep = 3;
      targetStep = 3;
      applyProgress(1);
      window.addEventListener(
        'resize',
        () => {
          measureAnchors();
          applyProgress(1);
        },
        { passive: true }
      );
      return;
    }

    let inViewport = true;
    let rafId = null;

    function tick() {
      rafId = null;
      applyProgress(computeScrollProgress());
    }

    function scheduleTick() {
      if (!inViewport || rafId !== null) return;
      rafId = window.requestAnimationFrame(tick);
    }

    if (typeof IntersectionObserver === 'function') {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.target !== section) return;
            inViewport = entry.isIntersecting;
            section.classList.toggle('is-offscreen', !inViewport);
            if (inViewport) {
              measureAnchors();
              scheduleTick();
            }
          });
        },
        { rootMargin: '220px 0px 220px 0px', threshold: 0 }
      );
      obs.observe(section);
    }

    // Clickable step pills scroll smoothly to each stage's landed state
    const jumpTargets = { 1: 0.40, 2: 0.66, 3: 0.96 };
    jumpBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const stepNum = Number(btn.getAttribute('data-hiw-jump') || 1);
        const targetP = jumpTargets[stepNum] || 0.40;
        const trackTop = track.getBoundingClientRect().top + window.scrollY;
        const scrollable = Math.max(1, track.offsetHeight - window.innerHeight);
        const topOffset = window.innerWidth < 960 ? 66 : 72;
        window.scrollTo({ top: trackTop - topOffset + scrollable * targetP, behavior: 'smooth' });
      });
    });

    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener(
      'resize',
      () => {
        measureAnchors();
        scheduleTick();
      },
      { passive: true }
    );

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        measureAnchors();
        scheduleTick();
      });
      ro.observe(stage);
    }

    measureAnchors();
    applyProgress(computeScrollProgress());
  }

  function initAboutChaosToClarity() {
    const section = document.getElementById('about');
    const track = document.getElementById('af-about-track');
    const speech = document.getElementById('af-about-speech');
    if (!section || !track) return;

    const cards = [1, 2].map((idx) => section.querySelector(`[data-about-card="${idx}"]`));
    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const range = (p, a, b) => clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isDesktop = () =>
      Boolean(window.matchMedia && window.matchMedia('(min-width: 960px)').matches);

    const messages = [
      'Hi! I turn long lectures into clean notes.',
      'Sorting the key concepts for you...',
      'Less rewinding. More learning!'
    ];
    let lastMsgIdx = -1;

    function applyAboutProgress(p) {
      // Stage 01 (0-30%): scattered; Stage 02 (30-68%): converge & align; Stage 03 (68-100%): completed notebook
      const gather = easeInOut(range(p, 0.22, 0.62));
      const book = easeInOut(range(p, 0.62, 0.86));
      const celebrate = Math.sin(range(p, 0.84, 1.0) * Math.PI);

      section.style.setProperty('--af-gather', gather.toFixed(4));
      section.style.setProperty('--af-book', book.toFixed(4));
      section.style.setProperty('--af-celebrate', celebrate.toFixed(4));
      section.classList.toggle('is-about-celebrate', p >= 0.78);

      const activeCard = p < 0.24 ? 0 : p < 0.62 ? 1 : 2;
      cards.forEach((card, idx) => {
        if (!card) return;
        const num = idx + 1;
        const revealed = (num === 1 && p >= 0.22) || (num === 2 && p >= 0.58);
        card.classList.toggle('is-card-revealed', revealed);
        card.classList.toggle('is-stage-active', activeCard === num);
      });

      const msgIdx = p < 0.30 ? 0 : p < 0.70 ? 1 : 2;
      if (speech && msgIdx !== lastMsgIdx) {
        lastMsgIdx = msgIdx;
        speech.textContent = messages[msgIdx];
      }
    }

    if (reduced) {
      section.classList.add('is-cards-entered');
      applyAboutProgress(1);
      return;
    }

    function computeProgress() {
      const rect = track.getBoundingClientRect();
      if (!isDesktop()) {
        return clamp((window.innerHeight * 0.72 - rect.top) / Math.max(1, rect.height * 0.68), 0, 1);
      }
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      return clamp((76 - rect.top) / scrollable, 0, 1);
    }

    let inView = false;
    let rafId = null;
    let currentP = computeProgress();
    let targetP = currentP;

    function tick() {
      rafId = null;
      const diff = targetP - currentP;
      if (Math.abs(diff) > 0.0015) {
        currentP += diff * 0.16;
        applyAboutProgress(currentP);
        if (inView) rafId = window.requestAnimationFrame(tick);
      } else {
        currentP = targetP;
        applyAboutProgress(currentP);
      }
    }

    function scheduleTick() {
      targetP = computeProgress();
      if (!inView || rafId !== null) return;
      rafId = window.requestAnimationFrame(tick);
    }

    if (typeof IntersectionObserver === 'function') {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.target !== section) return;
            inView = entry.isIntersecting;
            section.classList.toggle('is-offscreen', !inView);
            if (inView) {
              section.classList.add('is-cards-entered');
              scheduleTick();
            }
          });
        },
        { rootMargin: '180px 0px 180px 0px', threshold: 0 }
      );
      obs.observe(section);
    } else {
      section.classList.add('is-cards-entered');
    }

    // Allow clicking either card to smoothly focus its stage
    const cardTargets = { 1: 0.50, 2: 0.90 };
    cards.forEach((card, idx) => {
      if (!card) return;
      card.addEventListener('click', () => {
        const targetP = cardTargets[idx + 1] || 0.5;
        if (!isDesktop()) {
          applyAboutProgress(targetP);
          return;
        }
        const trackTop = track.getBoundingClientRect().top + window.scrollY;
        const scrollable = Math.max(1, track.offsetHeight - window.innerHeight);
        window.scrollTo({ top: trackTop - 76 + scrollable * targetP, behavior: 'smooth' });
      });
    });

    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', scheduleTick, { passive: true });
    applyAboutProgress(computeProgress());
  }

  function initFeaturesNotebookUnfold() {
    const section = document.getElementById('features');
    const track = document.getElementById('af-features-track');
    const speech = document.getElementById('af-features-speech');
    const tsTarget = document.getElementById('af-nb-ts-target');
    if (!section || !track) return;

    const cards = [1, 2, 3].map((idx) => section.querySelector(`[data-feature-card="${idx}"]`));
    const pages = [1, 2, 3].map((idx) => section.querySelector(`[data-nb-page="${idx}"]`));

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const range = (p, a, b) => clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isDesktop = () =>
      Boolean(window.matchMedia && window.matchMedia('(min-width: 960px)').matches);

    const messages = [
      "You learn, I'll handle the notes!",
      'I organize the important bits for you!',
      'Jump straight to what matters!',
      'Your revision material is ready!'
    ];
    let lastMsgIdx = -1;

    function applyFeaturesProgress(p) {
      // Physical 3D book choreography: 0 = Closed, 1 = Cover opens (Page 1), 2 = Page 1 flips (Page 2), 3 = Page 2 flips (Page 3)
      const activeFeature = p < 0.14 ? 0 : p < 0.44 ? 1 : p < 0.74 ? 2 : 3;

      section.classList.toggle('is-nb-open', activeFeature >= 1);
      section.classList.toggle('is-feat-celebrate', activeFeature === 3);

      // Right-side feature cards appear one by one linked to each page flip & stay visible
      cards.forEach((card, idx) => {
        if (!card) return;
        const num = idx + 1;
        card.classList.toggle('is-card-revealed', activeFeature >= num);
        card.classList.toggle('is-stage-active', activeFeature === num);
      });

      // Physical page leaves: Page 1 flips when stage >= 2; Page 2 flips when stage >= 3
      pages.forEach((pageEl, idx) => {
        if (!pageEl) return;
        const pageNum = idx + 1;
        pageEl.classList.toggle('is-active', activeFeature === pageNum);
        pageEl.classList.toggle('is-flipped', pageNum < 3 && activeFeature > pageNum);
      });

      if (speech && activeFeature !== lastMsgIdx) {
        lastMsgIdx = activeFeature;
        speech.textContent = messages[activeFeature];
      }
    }

    if (reduced) {
      section.classList.add('is-cards-entered');
      applyFeaturesProgress(0.38);
      return;
    }

    function computeProgress() {
      const rect = track.getBoundingClientRect();
      if (!isDesktop()) {
        return clamp((window.innerHeight * 0.72 - rect.top) / Math.max(1, rect.height * 0.68), 0, 1);
      }
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      return clamp((76 - rect.top) / scrollable, 0, 1);
    }

    let inView = false;
    let rafId = null;

    function tick() {
      rafId = null;
      applyFeaturesProgress(computeProgress());
    }

    function scheduleTick() {
      if (!inView || rafId !== null) return;
      rafId = window.requestAnimationFrame(tick);
    }

    if (typeof IntersectionObserver === 'function') {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.target !== section) return;
            inView = entry.isIntersecting;
            section.classList.toggle('is-offscreen', !inView);
            if (inView) {
              section.classList.add('is-cards-entered');
              scheduleTick();
            }
          });
        },
        { rootMargin: '180px 0px 180px 0px', threshold: 0 }
      );
      obs.observe(section);
    } else {
      section.classList.add('is-cards-entered');
    }

    // Allow clicking any feature card to preview its notebook page
    const cardTargets = { 1: 0.38, 2: 0.66, 3: 0.94 };
    cards.forEach((card, idx) => {
      if (!card) return;
      card.addEventListener('click', () => {
        const targetP = cardTargets[idx + 1] || 0.38;
        if (!isDesktop()) {
          applyFeaturesProgress(targetP);
          return;
        }
        const trackTop = track.getBoundingClientRect().top + window.scrollY;
        const scrollable = Math.max(1, track.offsetHeight - window.innerHeight);
        window.scrollTo({ top: trackTop - 76 + scrollable * targetP, behavior: 'smooth' });
      });
    });

    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', scheduleTick, { passive: true });
    applyFeaturesProgress(computeProgress());
  }

  function initWorkstationEntrance() {
    const section = document.getElementById('try-free');
    if (!section) return;

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const range = (p, a, b) => clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function applyWsProgress(p) {
      section.style.setProperty('--ws-enter', easeOut(range(p, 0.0, 0.32)).toFixed(3));
      section.style.setProperty('--ws-desk', easeOut(range(p, 0.14, 0.52)).toFixed(3));
      section.style.setProperty('--ws-boo', easeOut(range(p, 0.28, 0.68)).toFixed(3));
      section.style.setProperty('--ws-docs', easeOut(range(p, 0.44, 0.85)).toFixed(3));
    }

    if (reduced) {
      applyWsProgress(1);
      return;
    }

    function computeProgress() {
      const rect = section.getBoundingClientRect();
      const span = Math.max(1, window.innerHeight * 0.72);
      return clamp((window.innerHeight - rect.top) / span, 0, 1);
    }

    let inView = false;
    let rafId = null;

    function tick() {
      rafId = null;
      applyWsProgress(computeProgress());
    }

    function scheduleTick() {
      if (!inView || rafId !== null) return;
      rafId = window.requestAnimationFrame(tick);
    }

    if (typeof IntersectionObserver === 'function') {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.target !== section) return;
            inView = entry.isIntersecting;
            section.classList.toggle('is-offscreen', !inView);
            if (inView) scheduleTick();
          });
        },
        { rootMargin: '160px 0px 160px 0px', threshold: 0 }
      );
      obs.observe(section);
    }

    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', scheduleTick, { passive: true });
    applyWsProgress(computeProgress());
  }

  function initDoorwayCTA() {
    const section = document.getElementById('final-cta');
    const track = document.getElementById('fj-door-track');
    if (!section || !track) return;

    // Split "Your next chapter / starts here." into word-grouped fade-in letters (never breaks mid-word, zero innerHTML)
    const headingEl = document.getElementById('final-cta-heading');
    if (headingEl && !headingEl.dataset.splitDone) {
      headingEl.dataset.splitDone = '1';
      headingEl.setAttribute('aria-label', 'Your next chapter starts here.');
      const lines = ['Your next chapter', 'starts here.'];
      const frag = document.createDocumentFragment();
      let charIdx = 0;
      lines.forEach((line, lineIdx) => {
        if (lineIdx > 0) frag.appendChild(document.createElement('br'));
        const words = line.split(' ');
        words.forEach((word, wIdx) => {
          if (wIdx > 0) frag.appendChild(document.createTextNode(' '));
          const wordSpan = document.createElement('span');
          wordSpan.className = 'fj-door-word';
          wordSpan.setAttribute('aria-hidden', 'true');
          for (let i = 0; i < word.length; i += 1) {
            const span = document.createElement('span');
            span.className = 'fj-door-char';
            span.style.setProperty('--ci', String(charIdx));
            span.textContent = word[i];
            wordSpan.appendChild(span);
            charIdx += 1;
          }
          frag.appendChild(wordSpan);
        });
      });
      headingEl.replaceChildren(frag);
    }

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const range = (p, a, b) => clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isDesktop = () =>
      Boolean(window.matchMedia && window.matchMedia('(min-width: 960px)').matches);

    function applyDoorProgress(p) {
      // Stage 01 (0-18%): Arrival; Stage 02 (18-38%): Approach; Stage 03 (38-68%): Opening; Stage 04 (68-88%): Welcome; Stage 05 (88-100%): Rest
      const arrive = easeInOut(range(p, 0.0, 0.18));
      const approach = easeInOut(range(p, 0.18, 0.38));
      const open = easeInOut(range(p, 0.38, 0.68));
      const welcome = easeInOut(range(p, 0.68, 0.88));

      // Reverse-safe movement: Boo steps back during 88->68% BEFORE door closes during 68->38%
      const booX = approach * 26 + welcome * 18;
      const booY = -welcome * 5;

      section.style.setProperty('--door-arrive', arrive.toFixed(4));
      section.style.setProperty('--door-open', open.toFixed(4));
      section.style.setProperty('--door-welcome', welcome.toFixed(4));
      section.style.setProperty('--door-boo-x', booX.toFixed(2));
      section.style.setProperty('--door-boo-y', booY.toFixed(2));

      section.classList.toggle('is-door-lit', p >= 0.24);
      section.classList.toggle('is-door-welcome', p >= 0.72);
    }

    if (reduced) {
      section.classList.add('is-door-heading-visible');
      applyDoorProgress(1);
      return;
    }

    function computeProgress() {
      const rect = track.getBoundingClientRect();
      if (!isDesktop()) {
        return clamp((window.innerHeight * 0.76 - rect.top) / Math.max(1, rect.height * 0.7), 0, 1);
      }
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      return clamp((76 - rect.top) / scrollable, 0, 1);
    }

    let inView = false;
    let rafId = null;
    let currentP = computeProgress();
    let targetP = currentP;

    function tick() {
      rafId = null;
      const diff = targetP - currentP;
      if (Math.abs(diff) > 0.0015) {
        currentP += diff * 0.16;
        applyDoorProgress(currentP);
        if (inView) rafId = window.requestAnimationFrame(tick);
      } else {
        currentP = targetP;
        applyDoorProgress(currentP);
      }
    }

    function scheduleTick() {
      targetP = computeProgress();
      if (!inView || rafId !== null) return;
      rafId = window.requestAnimationFrame(tick);
    }

    if (typeof IntersectionObserver === 'function') {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.target !== section) return;
            inView = entry.isIntersecting;
            section.classList.toggle('is-offscreen', !inView);
            if (inView) {
              section.classList.add('is-door-heading-visible');
              scheduleTick();
            } else {
              section.classList.remove('is-door-heading-visible');
            }
          });
        },
        { rootMargin: '120px 0px 120px 0px', threshold: 0 }
      );
      obs.observe(section);
    } else {
      section.classList.add('is-door-heading-visible');
    }

    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', scheduleTick, { passive: true });
    applyDoorProgress(currentP);
  }

  function initEditorialFooter() {
    const footer = document.getElementById('site-footer');
    if (!footer) return;

    // Split "Stay Lazy. Learn Smart." into individual fade-in letters via pure DOM API (zero innerHTML)
    const headline = footer.querySelector('.ef-headline');
    if (headline && !headline.dataset.splitDone) {
      headline.dataset.splitDone = '1';
      const raw = (headline.textContent || '').trim();
      if (raw) {
        headline.setAttribute('aria-label', raw);
        const frag = document.createDocumentFragment();
        for (let i = 0; i < raw.length; i += 1) {
          const span = document.createElement('span');
          span.className = 'ef-head-char';
          span.setAttribute('aria-hidden', 'true');
          span.style.setProperty('--ci', String(i));
          span.textContent = raw[i] === ' ' ? '\u00A0' : raw[i];
          frag.appendChild(span);
        }
        headline.replaceChildren(frag);
      }
    }

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof IntersectionObserver !== 'function') {
      footer.classList.add('is-footer-visible');
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.target !== footer) return;
          footer.classList.toggle('is-offscreen', !entry.isIntersecting);
          if (entry.isIntersecting && entry.intersectionRatio >= 0.14) {
            footer.classList.add('is-footer-visible');
          } else if (!entry.isIntersecting && entry.intersectionRatio === 0) {
            footer.classList.remove('is-footer-visible');
          }
        });
      },
      { threshold: [0, 0.14] }
    );

    obs.observe(footer);
  }

  async function init() {
    const yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    if (
      window.LazyNotesRouter &&
      typeof window.LazyNotesRouter.forwardAuthCallbackIfPresent === 'function'
    ) {
      if (window.LazyNotesRouter.forwardAuthCallbackIfPresent()) {
        return;
      }
    }

    bindMobileMenu();
    initHeroEntrance();
    initMascotTilt();
    initSectionMascots();
    initStoryNavbar();
    initStoryReveals();
    initAboutChaosToClarity();
    initFeaturesNotebookUnfold();
    initHowItWorksStaircase();
    initGuestGenerator();
    initWorkstationEntrance();
    initDoorwayCTA();
    initEditorialFooter();
    initScrollReveals();

    if (window.LazyNotesAuth && typeof window.LazyNotesAuth.init === 'function') {
      try {
        const snapshot = await window.LazyNotesAuth.init();
        applyAuthAwareLinks(Boolean(snapshot && snapshot.isAuthenticated));
      } catch {
        applyAuthAwareLinks(false);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
