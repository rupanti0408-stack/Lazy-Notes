/**
 * Lazy Notes — Dedicated Authentication Pages Controller
 *
 * Powers: auth.html (unified sliding Login/Sign Up), login.html, signup.html,
 *         forgot-password.html, reset-password.html, auth-callback.html
 * Reuses existing `window.LazyNotesAuth` & `window.LazyNotesRouter`.
 * Strictly renders all feedback via `textContent` (zero `innerHTML`).
 */

(() => {
  'use strict';

  const OTP_LENGTH = 8;
  const pageMode = (document.body && document.body.dataset.authPage) || '';
  const errorBanner = document.getElementById('auth-error-banner');
  const successBanner = document.getElementById('auth-success-banner');
  const signupErrorBanner = document.getElementById('signup-error-banner');
  const signupSuccessBanner = document.getElementById('signup-success-banner');

  function getActiveBanners(preferredPane) {
    const shell = document.getElementById('auth-sliding-shell');
    const useSignup =
      preferredPane === 'signup' ||
      (preferredPane !== 'login' && shell && shell.classList.contains('is-signup'));
    return {
      err: (useSignup && signupErrorBanner) || errorBanner,
      ok: (useSignup && signupSuccessBanner) || successBanner
    };
  }

  function clearBanners() {
    [errorBanner, successBanner, signupErrorBanner, signupSuccessBanner].forEach((el) => {
      if (!el) return;
      el.hidden = true;
      el.textContent = '';
    });
  }

  function showError(msg, pane) {
    const { err, ok } = getActiveBanners(pane);
    if (ok) ok.hidden = true;
    if (err) {
      err.textContent = msg;
      err.hidden = false;
      err.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (window.LazyNotesToast && typeof window.LazyNotesToast.show === 'function') {
      window.LazyNotesToast.show(msg, 'error');
    }
  }

  function showSuccess(msg, pane) {
    const { err, ok } = getActiveBanners(pane);
    if (err) err.hidden = true;
    if (ok) {
      ok.textContent = msg;
      ok.hidden = false;
      ok.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (window.LazyNotesToast && typeof window.LazyNotesToast.show === 'function') {
      window.LazyNotesToast.show(msg, 'success');
    }
  }

  function setBusy(btn, busy, busyLabel, idleLabel) {
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy ? busyLabel : idleLabel;
  }

  function bindPasswordToggles() {
    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      if (btn.dataset.lnPassBound === 'true') return;
      btn.dataset.lnPassBound = 'true';
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-toggle-password');
        const input = targetId ? document.getElementById(targetId) : null;
        if (!input) return;
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        const label = showing ? 'Show password' : 'Hide password';
        btn.setAttribute('aria-pressed', String(!showing));
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
      });
    });
  }

  function bindGoogleButton() {
    const buttons = document.querySelectorAll('#auth-google-btn, [data-google-auth-btn]');
    buttons.forEach((btn) => {
      if (btn.dataset.lnGoogleBound === 'true') return;
      btn.dataset.lnGoogleBound = 'true';
      btn.addEventListener('click', async () => {
        clearBanners();
        const next = window.LazyNotesRouter
          ? window.LazyNotesRouter.getNextFromQuery('generate.html')
          : 'generate.html';
        if (window.LazyNotesRouter) {
          window.LazyNotesRouter.storePostAuthNext(next);
        }

        btn.disabled = true;
        try {
          await window.LazyNotesAuth.signInWithGoogle();
        } catch (err) {
          btn.disabled = false;
          showError(err && err.message ? err.message : 'Google sign-in failed. Please try again.');
        }
      });
    });
  }

  const cooldownTimers = new WeakMap();

  function startButtonCooldown(btn, seconds, idleLabel) {
    if (!btn || !Number.isFinite(seconds) || seconds <= 0) return false;
    const existing = cooldownTimers.get(btn);
    if (existing) window.clearInterval(existing);

    let remaining = Math.ceil(seconds);
    btn.disabled = true;
    btn.dataset.cooldownActive = 'true';
    btn.textContent = `Try again in ${remaining}s`;

    const timerId = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(timerId);
        cooldownTimers.delete(btn);
        delete btn.dataset.cooldownActive;
        btn.disabled = false;
        btn.textContent = idleLabel;
      } else {
        btn.textContent = `Try again in ${remaining}s`;
      }
    }, 1000);
    cooldownTimers.set(btn, timerId);
    return true;
  }

  function maskEmail(email) {
    const clean = typeof email === 'string' ? email.trim() : '';
    const at = clean.indexOf('@');
    if (at <= 0) return clean;
    const local = clean.slice(0, at);
    const domain = clean.slice(at + 1);
    const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${visible}${'*'.repeat(Math.max(2, Math.min(5, local.length - visible.length)))}@${domain}`;
  }

  let sharedOtpController = null;
  let sharedSwitchToSignup = null;

  function createOtpController() {
    const formView = document.getElementById('signup-form-view');
    const otpView = document.getElementById('signup-otp-view');
    const successView = document.getElementById('signup-otp-success-view');
    const maskedEmailEl = document.getElementById('otp-masked-email');
    const otpForm = document.getElementById('otp-verify-form');
    const resendBtn = document.getElementById('otp-resend-btn');
    const changeEmailBtn = document.getElementById('otp-change-email-btn');

    if (!otpView || !otpForm || !window.LazyNotesOtpUI) return null;

    let pendingEmail = '';
    let isVerifying = false;
    let isResending = false;
    let ui = null;

    const performVerify = async (token) => {
      if (isVerifying) return;
      if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(token)) {
        ui.showError(`Please enter all ${OTP_LENGTH} digits from your email.`);
        ui.focusFirstEmpty();
        return;
      }

      isVerifying = true;
      ui.clearFeedback();
      ui.setLoading(true);
      let verified = false;
      try {
        const result = await window.LazyNotesAuth.verifyEmailOtp({
          email: pendingEmail,
          token
        });
        verified = true;
        ui.showSuccess();

        if (
          result &&
          result.user &&
          result.user.id &&
          window.LazyNotesCrypto &&
          typeof window.LazyNotesCrypto.ensureKeyReady === 'function'
        ) {
          try {
            await window.LazyNotesCrypto.ensureKeyReady(result.user.id);
          } catch {
            // Non-blocking; workspace router guard also initializes encryption
          }
        }

        const target = window.LazyNotesRouter
          ? window.LazyNotesRouter.getNextFromQuery('generate.html')
          : 'generate.html';
        window.setTimeout(() => {
          otpView.hidden = true;
          if (successView) successView.hidden = false;
        }, 480);
        window.setTimeout(() => {
          window.location.replace(target);
        }, 1150);
      } catch (err) {
        const fallbackMsg =
          window.LazyNotesAuth && typeof window.LazyNotesAuth.mapOtpError === 'function'
            ? window.LazyNotesAuth.mapOtpError(err)
            : "That code didn't work. Check it or request a new one.";
        ui.showError(err && err.message ? err.message : fallbackMsg);
        ui.focusFirst();
      } finally {
        isVerifying = false;
        if (!verified) ui.setLoading(false);
      }
    };

    ui = window.LazyNotesOtpUI.mount(otpView, {
      length: OTP_LENGTH,
      onComplete: performVerify
    });

    const showOtpStep = (email, options = {}) => {
      pendingEmail = String(email || '').trim();
      clearBanners();
      ui.clearDigits();
      ui.clearFeedback();
      ui.setLoading(false);
      if (maskedEmailEl) maskedEmailEl.textContent = maskEmail(pendingEmail);
      if (formView) formView.hidden = true;
      if (successView) successView.hidden = true;
      otpView.hidden = false;
      if (options.initialNotice) ui.showInfo(options.initialNotice);
      if (options.startCooldownSeconds) ui.startCooldown(options.startCooldownSeconds);
      else ui.stopCooldown();
      window.requestAnimationFrame(() => ui.focusFirst());
    };

    const showFormStep = () => {
      ui.clearFeedback();
      ui.clearDigits();
      ui.stopCooldown();
      otpView.hidden = true;
      if (successView) successView.hidden = true;
      if (formView) formView.hidden = false;
      const emailEl = document.getElementById('signup-email');
      if (emailEl && pendingEmail && !emailEl.value) {
        emailEl.value = pendingEmail;
      }
      window.requestAnimationFrame(() => {
        if (emailEl) emailEl.focus();
      });
    };

    if (changeEmailBtn && changeEmailBtn.dataset.bound !== 'true') {
      changeEmailBtn.dataset.bound = 'true';
      changeEmailBtn.addEventListener('click', showFormStep);
    }

    otpView.querySelectorAll('[data-signup-otp-back]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', showFormStep);
    });

    if (resendBtn && resendBtn.dataset.bound !== 'true') {
      resendBtn.dataset.bound = 'true';
      resendBtn.addEventListener('click', async () => {
        if (isResending || isVerifying || ui.isCooldownActive()) return;
        if (!pendingEmail) {
          ui.showError('Missing email address. Please return to sign up.');
          return;
        }
        ui.clearFeedback();
        isResending = true;
        resendBtn.disabled = true;
        try {
          await window.LazyNotesAuth.resendSignupOtp(pendingEmail);
          ui.triggerResendAnim();
          ui.showInfo('New code sent! Check your inbox.');
          ui.clearDigits();
          ui.startCooldown(60);
          ui.focusFirst();
        } catch (err) {
          const fallbackMsg =
            window.LazyNotesAuth && typeof window.LazyNotesAuth.mapOtpError === 'function'
              ? window.LazyNotesAuth.mapOtpError(err)
              : 'Could not send a new verification code. Please try again.';
          ui.showError(err && err.message ? err.message : fallbackMsg);
          if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
            ui.startCooldown(err.retryAfterSeconds);
          } else {
            resendBtn.disabled = false;
          }
        } finally {
          isResending = false;
        }
      });
    }

    if (otpForm.dataset.bound !== 'true') {
      otpForm.dataset.bound = 'true';
      otpForm.addEventListener('submit', (e) => {
        e.preventDefault();
        performVerify(ui.getValue());
      });
    }

    return { showOtpStep, showFormStep };
  }

  function buildOtpInputBoxes(container, otpLength, onClear) {
    const digitInputs = [];
    const syncFilledClasses = () => {
      digitInputs.forEach((inp) => {
        inp.classList.toggle('is-filled', Boolean(inp.value));
      });
    };
    const clearDigits = () => {
      digitInputs.forEach((inp) => {
        inp.value = '';
        inp.classList.remove('is-filled');
      });
    };
    const getValue = () => digitInputs.map((inp) => inp.value).join('');
    const fillFromString = (raw, startIdx = 0) => {
      const digits = String(raw || '').replace(/\D/g, '').slice(0, otpLength);
      if (!digits) return;
      const offset = digits.length >= otpLength ? 0 : startIdx;
      for (let i = 0; i < digits.length && offset + i < otpLength; i++) {
        digitInputs[offset + i].value = digits[i];
      }
      syncFilledClasses();
      const focusIdx = Math.min(offset + digits.length, otpLength - 1);
      digitInputs[focusIdx].focus();
    };

    container.replaceChildren();
    container.style.gridTemplateColumns = `repeat(${otpLength}, minmax(0, 1fr))`;

    for (let i = 0; i < otpLength; i++) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'auth-otp-digit';
      inp.inputMode = 'numeric';
      inp.pattern = '[0-9]*';
      inp.maxLength = i === 0 ? otpLength : 1;
      inp.autocomplete = i === 0 ? 'one-time-code' : 'off';
      inp.setAttribute('aria-label', `Digit ${i + 1} of ${otpLength}`);
      inp.spellcheck = false;

      inp.addEventListener('input', () => {
        if (onClear) onClear();
        const cleaned = inp.value.replace(/\D/g, '');
        if (cleaned.length > 1) {
          fillFromString(cleaned, i);
          return;
        }
        inp.value = cleaned;
        syncFilledClasses();
        if (cleaned && i < otpLength - 1) {
          digitInputs[i + 1].focus();
        }
      });

      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace') {
          if (!inp.value && i > 0) {
            e.preventDefault();
            digitInputs[i - 1].value = '';
            syncFilledClasses();
            digitInputs[i - 1].focus();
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
        if (onClear) onClear();
        const pasted = (e.clipboardData || window.clipboardData)?.getData('text') || '';
        fillFromString(pasted, i);
      });

      inp.addEventListener('focus', () => inp.select());

      digitInputs.push(inp);
      container.appendChild(inp);
    }

    return {
      digitInputs,
      getValue,
      clearDigits,
      setDisabled: (disabled) => {
        digitInputs.forEach((inp) => {
          inp.disabled = disabled;
        });
      },
      focusFirst: () => {
        if (digitInputs[0]) digitInputs[0].focus();
      },
      focusFirstEmpty: () => {
        const empty = digitInputs.find((inp) => !inp.value);
        if (empty) empty.focus();
      }
    };
  }

  function evaluatePasswordStrength(pw) {
    const val = String(pw || '');
    if (!val) return { level: '', label: '' };
    let score = 0;
    if (val.length >= 8) score += 1;
    if (val.length >= 12) score += 1;
    if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score += 1;
    if (/\d/.test(val)) score += 1;
    if (/[^A-Za-z0-9]/.test(val)) score += 1;
    if (score <= 1) return { level: 'is-weak', label: 'Weak' };
    if (score === 2) return { level: 'is-fair', label: 'Fair' };
    if (score === 3) return { level: 'is-good', label: 'Good' };
    return { level: 'is-strong', label: 'Strong' };
  }

  function createRecoveryController({ standalone = false } = {}) {
    const loginView = document.getElementById('login-form-view');
    const emailView = document.getElementById('recovery-email-view');
    const otpView = document.getElementById('recovery-otp-view');
    const passView = document.getElementById('recovery-password-view');
    const successView = document.getElementById('recovery-success-view');
    if (!emailView || !otpView || !passView || !successView || !window.LazyNotesOtpUI) return null;

    const emailForm = document.getElementById('recovery-email-form');
    const emailInput = document.getElementById('recovery-email-input');
    const sendBtn = document.getElementById('recovery-send-btn');
    const emailErr = document.getElementById('recovery-email-error');

    const maskedEl = document.getElementById('recovery-masked-email');
    const otpForm = document.getElementById('recovery-otp-form');
    const resendBtn = document.getElementById('recovery-resend-btn');

    const passForm = document.getElementById('recovery-password-form');
    const newPassInput = document.getElementById('recovery-new-password');
    const confirmInput = document.getElementById('recovery-confirm-password');
    const saveBtn = document.getElementById('recovery-save-btn');
    const passErr = document.getElementById('recovery-password-error');
    const strengthBar = document.getElementById('recovery-strength-bar');
    const strengthLabel = document.getElementById('recovery-strength-label');

    let pendingEmail = '';
    let hasVerifiedRecoverySession = false;
    let isSending = false;
    let isVerifying = false;
    let isResending = false;
    let isSaving = false;
    let otpUi = null;

    const hideAlert = (box) => {
      if (!box) return;
      box.hidden = true;
      box.textContent = '';
    };
    const showAlert = (box, msg) => {
      if (!box) return;
      box.textContent = msg;
      box.hidden = false;
    };

    const showOnly = (target) => {
      if (loginView) loginView.hidden = target !== loginView;
      emailView.hidden = target !== emailView;
      otpView.hidden = target !== otpView;
      passView.hidden = target !== passView;
      successView.hidden = target !== successView;
    };

    const performRecoveryVerify = async (token) => {
      if (isVerifying) return;
      if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(token)) {
        otpUi.showError(`Please enter all ${OTP_LENGTH} digits from your email.`);
        otpUi.focusFirstEmpty();
        return;
      }

      isVerifying = true;
      otpUi.clearFeedback();
      otpUi.setLoading(true);
      let verified = false;
      try {
        const result = await window.LazyNotesAuth.verifyRecoveryOtp({
          email: pendingEmail,
          token
        });
        if (!result || !result.session) {
          throw new Error('Could not establish a valid recovery session. Please request a new code.');
        }
        verified = true;
        hasVerifiedRecoverySession = true;
        otpUi.showSuccess();
        window.setTimeout(() => {
          otpUi.clearDigits();
          showOnly(passView);
          if (newPassInput) newPassInput.focus();
        }, 620);
      } catch (err) {
        const fallbackMsg =
          window.LazyNotesAuth && typeof window.LazyNotesAuth.mapOtpError === 'function'
            ? window.LazyNotesAuth.mapOtpError(err)
            : "That code didn't work. Check it or request a new one.";
        otpUi.showError((err && err.message) || fallbackMsg);
        otpUi.focusFirst();
      } finally {
        isVerifying = false;
        if (!verified) otpUi.setLoading(false);
      }
    };

    otpUi = window.LazyNotesOtpUI.mount(otpView, {
      length: OTP_LENGTH,
      onComplete: performRecoveryVerify
    });

    const resetAllRecoveryFields = () => {
      hideAlert(emailErr);
      hideAlert(passErr);
      otpUi.clearFeedback();
      otpUi.clearDigits();
      otpUi.stopCooldown();
      otpUi.setLoading(false);
      if (newPassInput) newPassInput.value = '';
      if (confirmInput) confirmInput.value = '';
      if (strengthBar) strengthBar.className = 'auth-strength-bar';
      if (strengthLabel) strengthLabel.textContent = '';
      pendingEmail = '';
      hasVerifiedRecoverySession = false;
    };

    const openEmailStep = () => {
      clearBanners();
      hideAlert(emailErr);
      const loginEmail = document.getElementById('login-email');
      if (emailInput && loginEmail && loginEmail.value && !emailInput.value) {
        emailInput.value = loginEmail.value.trim();
      }
      showOnly(emailView);
      window.requestAnimationFrame(() => {
        if (emailInput) emailInput.focus();
      });
    };

    const cancelAndBackToLogin = async () => {
      const wasRecoveryActive = hasVerifiedRecoverySession;
      resetAllRecoveryFields();
      if (wasRecoveryActive && window.LazyNotesAuth && typeof window.LazyNotesAuth.clearRecoverySession === 'function') {
        await window.LazyNotesAuth.clearRecoverySession();
      }
      if (standalone) {
        window.location.replace('auth.html#login');
        return;
      }
      showOnly(loginView);
    };

    document.querySelectorAll('[data-recovery-back-login]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', cancelAndBackToLogin);
    });

    if (newPassInput && strengthBar && strengthLabel) {
      newPassInput.addEventListener('input', () => {
        const res = evaluatePasswordStrength(newPassInput.value);
        strengthBar.className = `auth-strength-bar ${res.level}`.trim();
        strengthLabel.textContent = res.label;
      });
    }

    if (emailForm && emailForm.dataset.bound !== 'true') {
      emailForm.dataset.bound = 'true';
      emailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isSending || (sendBtn && sendBtn.dataset.cooldownActive === 'true')) return;
        hideAlert(emailErr);
        const email = (emailInput && emailInput.value ? emailInput.value : '').trim();
        if (!email) {
          showAlert(emailErr, 'Please enter your email address.');
          return;
        }
        isSending = true;
        setBusy(sendBtn, true, 'Sending code...', 'Send OTP');
        let cooldownStarted = false;
        try {
          await window.LazyNotesAuth.sendRecoveryOtp(email);
          pendingEmail = email;
          if (maskedEl) maskedEl.textContent = maskEmail(pendingEmail);
          otpUi.clearFeedback();
          otpUi.clearDigits();
          otpUi.setLoading(false);
          showOnly(otpView);
          otpUi.startCooldown(60);
          window.requestAnimationFrame(() => otpUi.focusFirst());
        } catch (err) {
          const msg = err && err.message ? err.message : 'Could not send recovery code. Please try again.';
          showAlert(emailErr, msg);
          if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
            cooldownStarted = startButtonCooldown(sendBtn, err.retryAfterSeconds, 'Send OTP');
          }
        } finally {
          isSending = false;
          if (!cooldownStarted) {
            setBusy(sendBtn, false, 'Sending code...', 'Send OTP');
          }
        }
      });
    }

    if (resendBtn && resendBtn.dataset.bound !== 'true') {
      resendBtn.dataset.bound = 'true';
      resendBtn.addEventListener('click', async () => {
        if (isResending || isVerifying || otpUi.isCooldownActive()) return;
        if (!pendingEmail) {
          otpUi.showError('Missing email address. Please start again.');
          return;
        }
        otpUi.clearFeedback();
        isResending = true;
        resendBtn.disabled = true;
        try {
          await window.LazyNotesAuth.sendRecoveryOtp(pendingEmail);
          otpUi.triggerResendAnim();
          otpUi.showInfo('If an account exists, a new code has been sent.');
          otpUi.clearDigits();
          otpUi.startCooldown(60);
          otpUi.focusFirst();
        } catch (err) {
          otpUi.showError((err && err.message) || 'Could not resend recovery code. Please try again.');
          if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
            otpUi.startCooldown(err.retryAfterSeconds);
          } else {
            resendBtn.disabled = false;
          }
        } finally {
          isResending = false;
        }
      });
    }

    if (otpForm && otpForm.dataset.bound !== 'true') {
      otpForm.dataset.bound = 'true';
      otpForm.addEventListener('submit', (e) => {
        e.preventDefault();
        performRecoveryVerify(otpUi.getValue());
      });
    }

    if (passForm && passForm.dataset.bound !== 'true') {
      passForm.dataset.bound = 'true';
      passForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isSaving) return;
        hideAlert(passErr);

        if (!hasVerifiedRecoverySession) {
          showAlert(passErr, 'Your recovery session is invalid or expired. Please start over.');
          return;
        }

        const newPassword = newPassInput && newPassInput.value ? newPassInput.value : '';
        const confirm = confirmInput && confirmInput.value ? confirmInput.value : '';

        if (newPassword.length < 8) {
          showAlert(passErr, 'New password must be at least 8 characters long.');
          return;
        }
        if (newPassword !== confirm) {
          showAlert(passErr, 'Passwords do not match.');
          return;
        }

        isSaving = true;
        setBusy(saveBtn, true, 'Updating password...', 'Reset Password');
        try {
          await window.LazyNotesAuth.updatePassword(newPassword);
          // Sign out the recovery session immediately after updating password
          await window.LazyNotesAuth.clearRecoverySession();
          resetAllRecoveryFields();
          showOnly(successView);
        } catch (err) {
          showAlert(passErr, (err && err.message) || 'Could not update your password. Please try again.');
        } finally {
          isSaving = false;
          setBusy(saveBtn, false, 'Updating password...', 'Reset Password');
        }
      });
    }

    return { openEmailStep, cancelAndBackToLogin };
  }

  function bindLoginForm() {
    const form = document.getElementById('login-form');
    const emailInput = document.getElementById('login-email');
    const passInput = document.getElementById('login-password');
    const submitBtn = document.getElementById('login-submit-btn');
    const unverifiedWrap = document.getElementById('login-unverified-wrap');
    const resumeOtpBtn = document.getElementById('login-resume-otp-btn');
    if (!form || form.dataset.authBound === 'true') return;
    form.dataset.authBound = 'true';

    let isSubmitting = false;
    let unverifiedEmail = '';

    if (resumeOtpBtn) {
      resumeOtpBtn.addEventListener('click', async () => {
        const targetEmail = unverifiedEmail || (emailInput && emailInput.value ? emailInput.value.trim() : '');
        if (!targetEmail) {
          showError('Please enter your email address first.', 'login');
          return;
        }
        if (sharedOtpController) {
          if (sharedSwitchToSignup) sharedSwitchToSignup();
          sharedOtpController.showOtpStep(targetEmail);
          try {
            await window.LazyNotesAuth.resendSignupOtp(targetEmail);
            const ok = document.getElementById('otp-success-banner');
            if (ok) {
              ok.textContent = 'A fresh verification code has been sent to your email.';
              ok.hidden = false;
            }
          } catch (err) {
            const er = document.getElementById('otp-error-banner');
            if (er) {
              er.textContent = (err && err.message) || 'Could not send a new code right now. You can retry below.';
              er.hidden = false;
            }
          }
        } else {
          window.location.href = 'signup.html';
        }
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting || (submitBtn && submitBtn.dataset.cooldownActive === 'true')) return;
      clearBanners();
      if (unverifiedWrap) unverifiedWrap.hidden = true;
      const email = (emailInput && emailInput.value ? emailInput.value : '').trim();
      const password = passInput && passInput.value ? passInput.value : '';

      if (!email || !password) {
        showError('Please enter both your email address and password.');
        return;
      }

      isSubmitting = true;
      setBusy(submitBtn, true, 'Signing in...', 'Sign In');
      let redirecting = false;
      let cooldownStarted = false;
      try {
        await window.LazyNotesAuth.signInWithEmail({ email, password });
        redirecting = true;
        const target = window.LazyNotesRouter.getNextFromQuery('generate.html');
        window.location.replace(target);
      } catch (err) {
        const msg = err && err.message ? err.message : 'Unable to sign in. Please try again.';
        showError(msg);
        if (
          (err && err.code === 'email_not_confirmed') ||
          /verify your email|email not confirmed/i.test(msg)
        ) {
          unverifiedEmail = email;
          if (unverifiedWrap) unverifiedWrap.hidden = false;
        }
        if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
          cooldownStarted = startButtonCooldown(submitBtn, err.retryAfterSeconds, 'Sign In');
        }
      } finally {
        isSubmitting = false;
        if (!redirecting && !cooldownStarted) {
          setBusy(submitBtn, false, 'Signing in...', 'Sign In');
        }
      }
    });
  }

  function bindSignupForm() {
    const form = document.getElementById('signup-form');
    const nameInput = document.getElementById('signup-name');
    const emailInput = document.getElementById('signup-email');
    const passInput = document.getElementById('signup-password');
    const confirmInput = document.getElementById('signup-confirm-password');
    const termsCheckbox = document.getElementById('signup-terms-checkbox');
    const submitBtn = document.getElementById('signup-submit-btn');
    if (!form || form.dataset.authBound === 'true') return;
    form.dataset.authBound = 'true';

    if (!sharedOtpController) {
      sharedOtpController = createOtpController();
    }

    let isSubmitting = false;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting || (submitBtn && submitBtn.dataset.cooldownActive === 'true')) return;
      clearBanners();

      const fullName = (nameInput && nameInput.value ? nameInput.value : '').trim();
      const email = (emailInput && emailInput.value ? emailInput.value : '').trim();
      const password = passInput && passInput.value ? passInput.value : '';
      const confirm = confirmInput && confirmInput.value ? confirmInput.value : '';

      if (!fullName || fullName.length < 2) {
        showError('Please enter your display name (at least 2 characters).', 'signup');
        return;
      }
      if (!email) {
        showError('Please enter a valid email address.', 'signup');
        return;
      }
      if (password.length < 8) {
        showError('Password must be at least 8 characters long.', 'signup');
        return;
      }
      if (password !== confirm) {
        showError('Passwords do not match.', 'signup');
        return;
      }
      if (termsCheckbox && !termsCheckbox.checked) {
        showError('Please agree to the Terms of Service and acknowledge the Privacy Policy to continue.', 'signup');
        return;
      }

      isSubmitting = true;
      setBusy(submitBtn, true, 'Creating account...', 'Create Account');
      let redirecting = false;
      let cooldownStarted = false;
      try {
        const result = await window.LazyNotesAuth.signUpWithEmail({ fullName, email, password });
        if (result && result.session) {
          redirecting = true;
          const target = window.LazyNotesRouter.getNextFromQuery('generate.html');
          window.location.replace(target);
        } else if (result && result.alreadyRegisteredHint) {
          showError(
            'An account with this email already exists. Please sign in or reset your password.',
            'signup'
          );
        } else if (result && result.needsEmailVerification) {
          // Preserve registered email in memory BEFORE resetting the registration form
          const registeredEmail = email;
          if (sharedOtpController) {
            sharedOtpController.showOtpStep(registeredEmail, {
              startCooldownSeconds: 60
            });
            form.reset();
          } else {
            // Clear passwords immediately even if OTP container is unexpectedly missing
            if (passInput) passInput.value = '';
            if (confirmInput) confirmInput.value = '';
            showSuccess(
              `Account created! Please check your email inbox for your ${OTP_LENGTH}-digit verification code.`,
              'signup'
            );
          }
        } else {
          showError('Could not complete account creation. Please try again.', 'signup');
        }
      } catch (err) {
        showError(err && err.message ? err.message : 'Registration failed. Please try again.', 'signup');
        if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
          cooldownStarted = startButtonCooldown(submitBtn, err.retryAfterSeconds, 'Create Account');
        }
      } finally {
        isSubmitting = false;
        if (!redirecting && !cooldownStarted) {
          setBusy(submitBtn, false, 'Creating account...', 'Create Account');
        }
      }
    });
  }

  function initUnifiedTabs() {
    const shell = document.getElementById('auth-sliding-shell');
    const tabBar = document.getElementById('auth-segmented-tabs');
    const loginTabBtn = document.getElementById('tab-btn-login');
    const signupTabBtn = document.getElementById('tab-btn-signup');
    const overlayToSignup = document.getElementById('overlay-to-signup');
    const overlayToLogin = document.getElementById('overlay-to-login');
    const overlayNewHere = document.getElementById('overlay-new-here');
    const overlayWelcomeBack = document.getElementById('overlay-welcome-back');

    function setTab(mode, updateHash = true) {
      const isSignup = mode === 'signup';
      clearBanners();
      if (shell) shell.classList.toggle('is-signup', isSignup);
      if (tabBar) tabBar.dataset.activeTab = isSignup ? 'signup' : 'login';
      if (loginTabBtn) loginTabBtn.setAttribute('aria-selected', String(!isSignup));
      if (signupTabBtn) signupTabBtn.setAttribute('aria-selected', String(isSignup));
      if (overlayNewHere) overlayNewHere.hidden = isSignup;
      if (overlayWelcomeBack) overlayWelcomeBack.hidden = !isSignup;

      if (updateHash && window.history && window.history.replaceState) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}#${isSignup ? 'signup' : 'login'}`
        );
      }
    }

    sharedSwitchToSignup = () => setTab('signup');

    if (loginTabBtn) loginTabBtn.addEventListener('click', () => setTab('login'));
    if (signupTabBtn) signupTabBtn.addEventListener('click', () => setTab('signup'));
    if (overlayToSignup) overlayToSignup.addEventListener('click', () => setTab('signup'));
    if (overlayToLogin) overlayToLogin.addEventListener('click', () => setTab('login'));

    const initialHash = (window.location.hash || '').toLowerCase();
    setTab(initialHash === '#signup' ? 'signup' : 'login', false);
  }

  async function initUnifiedPage() {
    const snapshot = await window.LazyNotesRouter.redirectIfAuthenticated();
    if (snapshot && snapshot.isAuthenticated && !snapshot.recoveryMode) return;
    if (snapshot && snapshot.oauthError) {
      showError(snapshot.oauthError);
      window.LazyNotesAuth.clearOAuthError();
    }
    initUnifiedTabs();
    bindPasswordToggles();
    bindGoogleButton();
    bindLoginForm();
    bindSignupForm();

    const recoveryCtrl = createRecoveryController({ standalone: false });
    const forgotLink = document.getElementById('login-forgot-link');
    if (forgotLink && recoveryCtrl) {
      forgotLink.addEventListener('click', (e) => {
        e.preventDefault();
        recoveryCtrl.openEmailStep();
      });
    }
    if (recoveryCtrl && (window.location.hash || '').toLowerCase() === '#forgot') {
      recoveryCtrl.openEmailStep();
    }
  }

  async function initLoginPage() {
    const snapshot = await window.LazyNotesRouter.redirectIfAuthenticated();
    if (snapshot && snapshot.isAuthenticated) return;
    if (snapshot && snapshot.oauthError) {
      showError(snapshot.oauthError);
      window.LazyNotesAuth.clearOAuthError();
    }
    bindPasswordToggles();
    bindGoogleButton();
    bindLoginForm();
  }

  async function initSignupPage() {
    const snapshot = await window.LazyNotesRouter.redirectIfAuthenticated();
    if (snapshot && snapshot.isAuthenticated) return;
    if (snapshot && snapshot.oauthError) {
      showError(snapshot.oauthError);
      window.LazyNotesAuth.clearOAuthError();
    }
    bindPasswordToggles();
    bindGoogleButton();
    bindSignupForm();
  }

  async function initForgotPage() {
    await window.LazyNotesAuth.init();
    bindPasswordToggles();
    createRecoveryController({ standalone: true });
  }

  async function initResetPage() {
    const snapshot = await window.LazyNotesAuth.init();
    bindPasswordToggles();
    const form = document.getElementById('reset-form');
    const newPassInput = document.getElementById('reset-new-password');
    const confirmInput = document.getElementById('reset-confirm-password');
    const submitBtn = document.getElementById('reset-submit-btn');

    if (snapshot && snapshot.oauthError) {
      showError(snapshot.oauthError);
    }

    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearBanners();

      const currentSnap = window.LazyNotesAuth.getSnapshot();
      if (!currentSnap.isAuthenticated) {
        showError(
          'Your recovery link is missing or has expired. Please request a new password reset link.'
        );
        return;
      }

      const newPassword = newPassInput && newPassInput.value ? newPassInput.value : '';
      const confirm = confirmInput && confirmInput.value ? confirmInput.value : '';

      if (newPassword.length < 8) {
        showError('New password must be at least 8 characters long.');
        return;
      }
      if (newPassword !== confirm) {
        showError('New passwords do not match.');
        return;
      }

      setBusy(submitBtn, true, 'Updating password...', 'Update Password');
      try {
        await window.LazyNotesAuth.updatePassword(newPassword);
        showSuccess('Password updated successfully! Redirecting to your workspace...');
        form.reset();
        window.setTimeout(() => {
          window.location.replace('generate.html');
        }, 1100);
      } catch (err) {
        showError(err && err.message ? err.message : 'Could not update password. Please try again.');
        setBusy(submitBtn, false, 'Updating password...', 'Update Password');
      }
    });
  }

  async function initCallbackPage() {
    const loadingBox = document.getElementById('callback-loading');
    const errorActions = document.getElementById('callback-error-actions');
    const errorBoo = document.getElementById('callback-error-boo');
    const verifiedBox = document.getElementById('callback-verified');
    const resendForm = document.getElementById('callback-resend-form');
    const resendEmailInput = document.getElementById('callback-resend-email');
    const resendBtn = document.getElementById('callback-resend-btn');
    const hadCodeParam = new URLSearchParams(window.location.search).has('code');

    if (resendForm && resendForm.dataset.authBound !== 'true') {
      resendForm.dataset.authBound = 'true';
      let isResending = false;
      resendForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isResending || (resendBtn && resendBtn.dataset.cooldownActive === 'true')) return;
        const email = (resendEmailInput && resendEmailInput.value ? resendEmailInput.value : '').trim();
        if (!email) {
          showError('Please enter the email address you signed up with.');
          return;
        }
        isResending = true;
        setBusy(resendBtn, true, 'Sending...', 'Resend Code');
        let cooldownStarted = false;
        try {
          await window.LazyNotesAuth.resendSignupOtp(email);
          clearBanners();
          showSuccess('A new verification code has been sent! Please check your inbox.');
          cooldownStarted = startButtonCooldown(resendBtn, 60, 'Resend Code');
        } catch (err) {
          showError(
            err && err.message ? err.message : 'Could not send a new verification code. Please try again.'
          );
          if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
            cooldownStarted = startButtonCooldown(resendBtn, err.retryAfterSeconds, 'Resend Code');
          }
        } finally {
          isResending = false;
          if (!cooldownStarted) {
            setBusy(resendBtn, false, 'Sending...', 'Resend Code');
          }
        }
      });
    }

    const showCallbackFailure = (msg) => {
      if (loadingBox) loadingBox.hidden = true;
      if (verifiedBox) verifiedBox.hidden = true;
      if (errorBoo) errorBoo.hidden = false;
      showError(msg);
      if (errorActions) errorActions.hidden = false;
    };

    const showEmailVerifiedReady = () => {
      if (loadingBox) loadingBox.hidden = true;
      if (errorBoo) errorBoo.hidden = true;
      if (errorActions) errorActions.hidden = true;
      if (verifiedBox) verifiedBox.hidden = false;
    };

    const snapshot = await window.LazyNotesAuth.init();

    if (snapshot && snapshot.oauthError) {
      showCallbackFailure(snapshot.oauthError);
      return;
    }

    if (snapshot && snapshot.pkceVerifierMissing && !snapshot.isAuthenticated) {
      showEmailVerifiedReady();
      return;
    }

    const finalize = async (snap) => {
      if (snap && snap.recoveryMode) {
        window.location.replace('reset-password.html');
        return true;
      }
      if (snap && snap.isAuthenticated) {
        if (
          snap.user &&
          snap.user.id &&
          window.LazyNotesCrypto &&
          typeof window.LazyNotesCrypto.ensureKeyReady === 'function'
        ) {
          try {
            await window.LazyNotesCrypto.ensureKeyReady(snap.user.id);
          } catch {
            // Non-blocking
          }
        }
        const target = window.LazyNotesRouter.consumePostAuthNext('generate.html');
        window.location.replace(target);
        return true;
      }
      return false;
    };

    if (await finalize(snapshot)) return;

    let resolved = false;
    const unsub = window.LazyNotesAuth.subscribe(async (nextSnap) => {
      if (resolved) return;
      if (await finalize(nextSnap)) {
        resolved = true;
        unsub();
      }
    });

    window.setTimeout(() => {
      if (resolved) return;
      unsub();
      if (hadCodeParam) {
        showEmailVerifiedReady();
      } else {
        showCallbackFailure(
          'Sign-in could not be completed or the link has expired. Please try signing in again.'
        );
      }
    }, 6000);
  }

  function boot() {
    if (pageMode === 'unified') initUnifiedPage();
    else if (pageMode === 'login') initLoginPage();
    else if (pageMode === 'signup') initSignupPage();
    else if (pageMode === 'forgot') initForgotPage();
    else if (pageMode === 'reset') initResetPage();
    else if (pageMode === 'callback') initCallbackPage();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
