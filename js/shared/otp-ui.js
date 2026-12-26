/**
 * Lazy Notes — Shared 8-Digit OTP Verification UI Component
 *
 * Strictly zero `innerHTML` and zero web storage. Does NOT alter authentication
 * logic, Supabase configuration, or OTP generation/verification.
 */
(() => {
  'use strict';

  const DEFAULT_OTP_LENGTH = 8;
  const RING_CIRCUMFERENCE = 50.27;

  const MASCOT_ASSETS = {
    idle: 'assets/images/ghost-about.png',
    error: 'assets/images/boo-confused.png',
    success: 'assets/images/boo-thumbs-up.png'
  };

  function mount(containerEl, options = {}) {
    if (!containerEl) return null;

    const otpLength =
      typeof options.length === 'number' && options.length >= 4 && options.length <= 10
        ? options.length
        : DEFAULT_OTP_LENGTH;
    const half = Math.ceil(otpLength / 2);

    const groupsWrap = options.groupsEl || containerEl.querySelector('.ln-otp-groups');
    const successMark = options.successMarkEl || containerEl.querySelector('.ln-otp-success-mark');
    const feedbackEl = options.feedbackEl || containerEl.querySelector('.ln-otp-feedback');
    const booStage = options.booStageEl || containerEl.querySelector('.ln-otp-boo-stage');
    const booImg = options.booImgEl || (booStage && booStage.querySelector('.ln-otp-boo-img'));
    const verifyBtn = options.verifyBtnEl || containerEl.querySelector('.ln-otp-verify-btn');
    const verifyLabel = verifyBtn ? verifyBtn.querySelector('.ln-otp-verify-label') : null;
    const verifySpinner = verifyBtn ? verifyBtn.querySelector('.ln-otp-spinner') : null;
    const timerWrap = options.timerWrapEl || containerEl.querySelector('.ln-otp-timer-wrap');
    const timerRing = timerWrap ? timerWrap.querySelector('.ln-otp-ring-fill') : null;
    const timerText = timerWrap ? timerWrap.querySelector('.ln-otp-timer-text') : null;
    const resendBtn = options.resendBtnEl || containerEl.querySelector('.ln-otp-resend-btn');

    const digitInputs = [];
    let cooldownInterval = 0;
    let cooldownTotal = 60;
    let lastSubmittedToken = '';
    let isBusy = false;

    const setBooState = (state, activeIdx = -1) => {
      if (!booStage) return;
      booStage.classList.remove('is-loading', 'is-error', 'is-success', 'is-resend');
      if (activeIdx >= 0) {
        const offset = Math.round(((activeIdx / Math.max(1, otpLength - 1)) - 0.5) * 14);
        booStage.style.setProperty('--boo-look-x', `${offset}px`);
      } else {
        booStage.style.setProperty('--boo-look-x', '0px');
      }
      if (booImg) {
        const nextSrc =
          state === 'error'
            ? MASCOT_ASSETS.error
            : state === 'success'
              ? MASCOT_ASSETS.success
              : MASCOT_ASSETS.idle;
        if (!booImg.getAttribute('src')?.endsWith(nextSrc)) {
          booImg.setAttribute('src', nextSrc);
        }
      }
      if (state === 'loading' || state === 'error' || state === 'success' || state === 'resend') {
        void booStage.offsetWidth;
        booStage.classList.add(`is-${state}`);
      }
    };

    const clearFeedback = () => {
      if (feedbackEl) {
        feedbackEl.textContent = '';
        feedbackEl.classList.remove('is-error', 'is-info');
      }
      if (groupsWrap) {
        groupsWrap.classList.remove('is-error', 'is-shake');
      }
      lastSubmittedToken = '';
    };

    const showError = (msg) => {
      if (feedbackEl) {
        feedbackEl.textContent = msg;
        feedbackEl.classList.remove('is-info');
        feedbackEl.classList.add('is-error');
      }
      if (groupsWrap) {
        groupsWrap.classList.add('is-error');
        groupsWrap.classList.remove('is-shake');
        void groupsWrap.offsetWidth;
        groupsWrap.classList.add('is-shake');
      }
      setBooState('error');
    };

    const showInfo = (msg) => {
      if (feedbackEl) {
        feedbackEl.textContent = msg;
        feedbackEl.classList.remove('is-error');
        feedbackEl.classList.add('is-info');
      }
      if (groupsWrap) {
        groupsWrap.classList.remove('is-error', 'is-shake');
      }
    };

    const showSuccess = () => {
      clearFeedback();
      if (groupsWrap) groupsWrap.classList.add('is-success');
      if (successMark) successMark.classList.add('is-visible');
      setBooState('success');
      setLoading(false);
      setDisabled(true);
    };

    const setDisabled = (disabled) => {
      digitInputs.forEach((inp) => {
        inp.disabled = disabled;
      });
    };

    const setLoading = (loading) => {
      isBusy = Boolean(loading);
      if (verifyBtn) {
        verifyBtn.disabled = isBusy;
        verifyBtn.classList.toggle('is-loading', isBusy);
      }
      if (verifySpinner) verifySpinner.hidden = !isBusy;
      if (verifyLabel) verifyLabel.textContent = isBusy ? 'Verifying...' : 'Verify Code';
      setDisabled(isBusy);
      if (isBusy) setBooState('loading');
    };

    const getValue = () => digitInputs.map((inp) => inp.value).join('');

    const syncFilled = () => {
      digitInputs.forEach((inp) => {
        inp.classList.toggle('is-filled', Boolean(inp.value));
      });
    };

    const clearDigits = () => {
      digitInputs.forEach((inp) => {
        inp.value = '';
        inp.classList.remove('is-filled', 'is-pop');
      });
      lastSubmittedToken = '';
      if (groupsWrap) groupsWrap.classList.remove('is-success', 'is-error', 'is-shake');
      if (successMark) successMark.classList.remove('is-visible');
      setBooState('idle');
    };

    const triggerPop = (inp) => {
      inp.classList.remove('is-pop');
      void inp.offsetWidth;
      inp.classList.add('is-pop');
    };

    const maybeAutoSubmit = () => {
      if (isBusy || typeof options.onComplete !== 'function') return;
      const val = getValue();
      if (val.length === otpLength && new RegExp(`^\\d{${otpLength}}$`).test(val)) {
        if (val === lastSubmittedToken) return;
        lastSubmittedToken = val;
        options.onComplete(val);
      }
    };

    const fillFromString = (raw, startIdx = 0) => {
      const digits = String(raw || '').replace(/\D/g, '').slice(0, otpLength);
      if (!digits) return;
      const offset = digits.length >= otpLength ? 0 : startIdx;
      for (let i = 0; i < digits.length && offset + i < otpLength; i++) {
        digitInputs[offset + i].value = digits[i];
        triggerPop(digitInputs[offset + i]);
      }
      syncFilled();
      const focusIdx = Math.min(offset + digits.length, otpLength - 1);
      digitInputs[focusIdx].focus();
      setBooState('idle', focusIdx);
      maybeAutoSubmit();
    };

    // Build 4 + 4 grouped OTP boxes cleanly without innerHTML
    if (groupsWrap) {
      groupsWrap.replaceChildren();
      const groupA = document.createElement('div');
      groupA.className = 'ln-otp-group';
      const sep = document.createElement('span');
      sep.className = 'ln-otp-sep';
      sep.setAttribute('aria-hidden', 'true');
      const groupB = document.createElement('div');
      groupB.className = 'ln-otp-group';

      const idPrefix = (groupsWrap.id || containerEl.id || 'ln-otp').replace(/[^a-zA-Z0-9_-]/g, '-');
      for (let i = 0; i < otpLength; i++) {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.id = `${idPrefix}-digit-${i + 1}`;
        inp.name = `${idPrefix}-digit-${i + 1}`;
        inp.className = 'ln-otp-digit';
        inp.inputMode = 'numeric';
        inp.pattern = '[0-9]*';
        inp.maxLength = i === 0 ? otpLength : 1;
        inp.autocomplete = i === 0 ? 'one-time-code' : 'off';
        inp.setAttribute('aria-label', `Digit ${i + 1} of ${otpLength}`);
        inp.spellcheck = false;

        inp.addEventListener('focus', () => {
          inp.select();
          if (!isBusy) setBooState('idle', i);
        });

        inp.addEventListener('input', () => {
          clearFeedback();
          const cleaned = inp.value.replace(/\D/g, '');
          if (cleaned.length > 1) {
            fillFromString(cleaned, i);
            return;
          }
          inp.value = cleaned;
          syncFilled();
          if (cleaned) {
            triggerPop(inp);
            if (i < otpLength - 1) {
              digitInputs[i + 1].focus();
              setBooState('idle', i + 1);
            }
            maybeAutoSubmit();
          }
        });

        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Backspace') {
            if (!inp.value && i > 0) {
              e.preventDefault();
              digitInputs[i - 1].value = '';
              syncFilled();
              digitInputs[i - 1].focus();
              setBooState('idle', i - 1);
            }
          } else if (e.key === 'ArrowLeft' && i > 0) {
            e.preventDefault();
            digitInputs[i - 1].focus();
          } else if (e.key === 'ArrowRight' && i < otpLength - 1) {
            e.preventDefault();
            digitInputs[i + 1].focus();
          }
        });

        inp.addEventListener('paste', (e) => {
          e.preventDefault();
          clearFeedback();
          const pasted = (e.clipboardData || window.clipboardData)?.getData('text') || '';
          fillFromString(pasted, i);
        });

        digitInputs.push(inp);
        (i < half ? groupA : groupB).appendChild(inp);
      }

      groupsWrap.append(groupA, sep, groupB);
    }

    const stopCooldown = () => {
      if (cooldownInterval) {
        window.clearInterval(cooldownInterval);
        cooldownInterval = 0;
      }
      if (timerWrap) timerWrap.hidden = true;
      if (resendBtn) {
        resendBtn.hidden = false;
        resendBtn.disabled = false;
      }
    };

    const startCooldown = (seconds) => {
      if (cooldownInterval) {
        window.clearInterval(cooldownInterval);
        cooldownInterval = 0;
      }
      const total = Math.max(1, Math.ceil(seconds));
      cooldownTotal = total;
      let rem = total;

      const paint = () => {
        if (timerText) timerText.textContent = `${rem}s`;
        if (timerRing) {
          const offset = RING_CIRCUMFERENCE * (1 - rem / cooldownTotal);
          timerRing.style.strokeDashoffset = offset.toFixed(2);
        }
      };

      if (resendBtn) resendBtn.hidden = true;
      if (timerWrap) timerWrap.hidden = false;
      paint();

      cooldownInterval = window.setInterval(() => {
        rem -= 1;
        if (rem <= 0) {
          stopCooldown();
          return;
        }
        paint();
      }, 1000);
    };

    const triggerResendAnim = () => setBooState('resend');

    return {
      digitInputs,
      getValue,
      clearDigits,
      clearFeedback,
      showError,
      showInfo,
      showSuccess,
      setLoading,
      setDisabled,
      setBooState,
      triggerResendAnim,
      startCooldown,
      stopCooldown,
      isCooldownActive: () => Boolean(cooldownInterval),
      focusFirst: () => {
        if (digitInputs[0]) digitInputs[0].focus();
      },
      focusFirstEmpty: () => {
        const empty = digitInputs.find((inp) => !inp.value);
        if (empty) empty.focus();
      }
    };
  }

  window.LazyNotesOtpUI = {
    OTP_LENGTH: DEFAULT_OTP_LENGTH,
    mount
  };
})();
