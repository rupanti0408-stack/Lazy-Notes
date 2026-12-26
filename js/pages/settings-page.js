/**
 * Lazy Notes — Dedicated Account Settings Controller (`settings.html`)
 *
 * Preserves Profile editing, Password change/recovery, Appearance (Light/Dark/System),
 * browser-only JSON notes export, and server-verified Account Deletion.
 * Strictly renders all metadata via `textContent` (zero `innerHTML`) and never
 * stores decrypted notes or keys in web storage.
 */

(() => {
  'use strict';

  const el = {
    avatarTrigger: document.getElementById('settings-avatar-trigger'),
    avatarPreview: document.getElementById('settings-avatar-preview'),
    avatarInitials: document.getElementById('settings-avatar-initials'),
    summaryName: document.getElementById('settings-summary-name'),
    summaryEmail: document.getElementById('settings-summary-email'),
    createdDate: document.getElementById('settings-created-date'),
    providerBadges: document.getElementById('settings-provider-badges'),
    profileError: document.getElementById('settings-profile-error'),
    profileSuccess: document.getElementById('settings-profile-success'),
    profileForm: document.getElementById('settings-profile-form'),
    displayNameInput: document.getElementById('settings-display-name'),
    avatarFileInput: document.getElementById('settings-avatar-file'),
    uploadAvatarBtn: document.getElementById('settings-upload-avatar-btn'),
    clearAvatarBtn: document.getElementById('settings-clear-avatar-btn'),
    avatarStatus: document.getElementById('settings-avatar-status'),
    profileSaveBtn: document.getElementById('settings-profile-save-btn'),

    authMethodsText: document.getElementById('settings-auth-methods-text'),
    logoutBtn: document.getElementById('settings-logout-btn'),
    openChangePwBtn: document.getElementById('sec-open-change-pw-btn'),
    changePwTitle: document.getElementById('sec-change-pw-title'),
    changePwDesc: document.getElementById('sec-change-pw-desc'),
    changePwModal: document.getElementById('sec-change-pw-modal'),
    changePwModalTitle: document.getElementById('sec-change-pw-modal-title'),
    changePwModalSub: document.getElementById('sec-change-pw-modal-sub'),
    currentPassWrap: document.getElementById('settings-current-pass-wrap'),
    passwordError: document.getElementById('settings-password-error'),
    passwordSuccess: document.getElementById('settings-password-success'),
    passwordForm: document.getElementById('settings-password-form'),
    currentPassInput: document.getElementById('settings-current-password'),
    newPassInput: document.getElementById('settings-new-password'),
    confirmPassInput: document.getElementById('settings-confirm-password'),
    passwordSaveBtn: document.getElementById('settings-password-save-btn'),
    changeStrengthBar: document.getElementById('sec-change-strength-bar'),
    changeStrengthLabel: document.getElementById('sec-change-strength-label'),

    emailVerifyDesc: document.getElementById('sec-email-verify-desc'),
    emailVerifyBadge: document.getElementById('sec-email-verify-badge'),

    openOtpResetBtn: document.getElementById('sec-open-otp-reset-btn'),
    otpResetModal: document.getElementById('sec-otp-reset-modal'),
    otpStepSend: document.getElementById('sec-otp-step-send'),
    otpStepVerify: document.getElementById('sec-otp-step-verify'),
    otpStepPassword: document.getElementById('sec-otp-step-password'),
    otpMaskedEmail: document.getElementById('sec-otp-masked-email'),
    otpMaskedEmail2: document.getElementById('sec-otp-masked-email-2'),
    otpSendError: document.getElementById('sec-otp-send-error'),
    otpSendBtn: document.getElementById('sec-otp-send-btn'),
    otpVerifyForm: document.getElementById('sec-otp-verify-form'),
    otpInputsContainer: document.getElementById('sec-otp-inputs'),
    otpResendBtn: document.getElementById('sec-otp-resend-btn'),
    otpVerifyBtn: document.getElementById('sec-otp-verify-btn'),
    otpPwError: document.getElementById('sec-otp-pw-error'),
    otpPwForm: document.getElementById('sec-otp-pw-form'),
    otpNewPassInput: document.getElementById('sec-otp-new-password'),
    otpConfirmPassInput: document.getElementById('sec-otp-confirm-password'),
    otpPwSaveBtn: document.getElementById('sec-otp-pw-save-btn'),
    otpStrengthBar: document.getElementById('sec-otp-strength-bar'),
    otpStrengthLabel: document.getElementById('sec-otp-strength-label'),

    signoutModal: document.getElementById('sec-signout-modal'),
    signoutConfirmBtn: document.getElementById('sec-signout-confirm-btn'),

    themeChoiceBtns: document.querySelectorAll('[data-theme-choice]'),
    exportJsonBtn: document.getElementById('settings-export-json-btn'),

    openDeleteBtn: document.getElementById('settings-open-delete-btn'),
    holdDeleteLabel: document.getElementById('settings-hold-delete-label'),
    holdDeleteHint: document.getElementById('settings-hold-delete-hint'),
    deleteModal: document.getElementById('delete-account-modal'),
    deleteError: document.getElementById('delete-acct-error'),
    deleteForm: document.getElementById('delete-account-form'),
    deletePasswordWrap: document.getElementById('delete-acct-password-wrap'),
    deletePasswordInput: document.getElementById('delete-acct-password'),
    deleteConfirmInput: document.getElementById('delete-acct-confirm-input'),
    deleteCancelBtn: document.getElementById('delete-acct-cancel'),
    deleteSubmitBtn: document.getElementById('delete-acct-submit')
  };

  const SAFE_AVATAR_RE = /^(?:https:\/\/|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$)/i;
  const ALLOWED_AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
  const AVATAR_SIZE_PX = 256;
  const DEFAULT_AVATAR_HINT = 'Choose from your files or gallery (PNG, JPG, or WebP, max 5 MB).';

  const OTP_LENGTH = 8;
  let isExporting = false;
  let isDeleting = false;
  let currentHasEmailPass = true;
  let pendingAvatarUrl = '';
  let hasUnsavedAvatarChange = false;
  let currentDisplayName = 'User';
  let currentEmail = '';
  let otpResendTimer = 0;

  function showToast(msg) {
    if (typeof window.LazyNotesShowToast === 'function') {
      window.LazyNotesShowToast(msg);
    }
  }

  function getInitials(name, email) {
    const src = (name || email || 'LN').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return src.slice(0, 2).toUpperCase();
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }).format(d);
  }

  function getProviders(user) {
    const set = new Set();
    if (user && Array.isArray(user.identities)) {
      user.identities.forEach((id) => {
        if (id && typeof id.provider === 'string') set.add(id.provider.toLowerCase());
      });
    }
    if (user && user.app_metadata) {
      if (typeof user.app_metadata.provider === 'string') set.add(user.app_metadata.provider.toLowerCase());
      if (Array.isArray(user.app_metadata.providers)) {
        user.app_metadata.providers.forEach((p) => {
          if (typeof p === 'string') set.add(p.toLowerCase());
        });
      }
    }
    return Array.from(set);
  }

  function setAlert(box, msg) {
    if (!box) return;
    if (!msg) {
      box.hidden = true;
      box.textContent = '';
    } else {
      box.textContent = msg;
      box.hidden = false;
    }
  }

  function renderAvatarPreview(avatarUrl, name, email) {
    if (!el.avatarPreview || !el.avatarInitials) return;
    if (avatarUrl && SAFE_AVATAR_RE.test(avatarUrl)) {
      el.avatarPreview.src = avatarUrl;
      el.avatarPreview.hidden = false;
      el.avatarInitials.hidden = true;
      el.avatarPreview.onerror = () => {
        el.avatarPreview.hidden = true;
        el.avatarInitials.textContent = getInitials(name, email);
        el.avatarInitials.hidden = false;
      };
    } else {
      el.avatarPreview.hidden = true;
      el.avatarPreview.removeAttribute('src');
      el.avatarInitials.textContent = getInitials(name, email);
      el.avatarInitials.hidden = false;
    }
    if (el.clearAvatarBtn) {
      el.clearAvatarBtn.disabled = !avatarUrl;
    }
  }

  function processAvatarFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) {
        reject(new Error('No image selected.'));
        return;
      }
      if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
        reject(new Error('Please choose a PNG, JPEG, WebP, or GIF image.'));
        return;
      }
      if (file.size > MAX_AVATAR_FILE_BYTES) {
        reject(new Error('Image is too large. Please choose a photo under 5 MB.'));
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Could not decode the selected image.'));
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = AVATAR_SIZE_PX;
          canvas.height = AVATAR_SIZE_PX;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Browser could not process the image.'));
            return;
          }

          // Center-crop to a clean square
          const srcW = img.naturalWidth || img.width;
          const srcH = img.naturalHeight || img.height;
          const side = Math.min(srcW, srcH);
          const sx = Math.floor((srcW - side) / 2);
          const sy = Math.floor((srcH - side) / 2);

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX);

          let dataUrl = canvas.toDataURL('image/webp', 0.84);
          if (!dataUrl.startsWith('data:image/webp;base64,')) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          }
          if (dataUrl.length > 95000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          }
          if (!SAFE_AVATAR_RE.test(dataUrl) || dataUrl.length > 120000) {
            reject(new Error('Could not compress this image. Please try another photo.'));
            return;
          }
          resolve(dataUrl);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function renderProfile(snapshot) {
    const user = snapshot && snapshot.user;
    const profile = snapshot && snapshot.profile;
    const name = (profile && profile.fullName) || (user && user.email) || 'User';
    const email = (profile && profile.email) || (user && user.email) || '';
    const avatarUrl = (profile && profile.avatarUrl) || '';

    currentDisplayName = name;
    currentEmail = email;

    if (el.summaryName) el.summaryName.textContent = name;
    if (el.summaryEmail) el.summaryEmail.textContent = email;
    if (el.createdDate) el.createdDate.textContent = formatDate((user && user.created_at) || (profile && profile.createdAt));

    if (el.displayNameInput && !el.displayNameInput.value) {
      el.displayNameInput.value = name;
    }

    if (!hasUnsavedAvatarChange) {
      pendingAvatarUrl = avatarUrl;
      renderAvatarPreview(avatarUrl, name, email);
      if (el.avatarStatus) {
        el.avatarStatus.textContent = DEFAULT_AVATAR_HINT;
      }
    }

    const providers = getProviders(user);
    const hasEmailPass = providers.includes('email');
    currentHasEmailPass = hasEmailPass;
    if (el.providerBadges) {
      el.providerBadges.replaceChildren();
      (providers.length ? providers : ['email']).forEach((p) => {
        const badge = document.createElement('span');
        badge.className = 'tag-pill';
        badge.textContent = p === 'google' ? 'Google OAuth' : p === 'email' ? 'Email & Password' : p;
        el.providerBadges.appendChild(badge);
      });
    }

    // Dynamic Change vs Set Password row for Email vs Google OAuth-only users
    if (el.changePwTitle) el.changePwTitle.textContent = hasEmailPass ? 'Change Password' : 'Set Password';
    if (el.changePwDesc) {
      el.changePwDesc.textContent = hasEmailPass
        ? 'Update your password using your current credentials.'
        : 'Signed in with Google OAuth. Add a password for email sign-in.';
    }
    if (el.openChangePwBtn) el.openChangePwBtn.textContent = hasEmailPass ? 'Change Password' : 'Set Password';
    if (el.changePwModalTitle) el.changePwModalTitle.textContent = hasEmailPass ? 'Change Password' : 'Set Password';
    if (el.changePwModalSub) {
      el.changePwModalSub.textContent = hasEmailPass
        ? 'Verify your current password and choose a strong new password.'
        : 'Create a strong password for your Google-linked account.';
    }
    if (el.currentPassWrap) el.currentPassWrap.hidden = !hasEmailPass;
    if (el.deletePasswordWrap) el.deletePasswordWrap.hidden = !hasEmailPass;

    // Live Email Verification Status directly from Supabase user object
    const isVerified = Boolean(user && (user.email_confirmed_at || user.confirmed_at));
    if (el.emailVerifyDesc) {
      el.emailVerifyDesc.textContent = email
        ? isVerified
          ? `${email} is confirmed.`
          : `${email} is awaiting verification.`
        : 'No email address associated with this account.';
    }
    if (el.emailVerifyBadge) {
      el.emailVerifyBadge.textContent = isVerified ? 'Verified' : 'Unverified';
      el.emailVerifyBadge.classList.toggle('is-verified', isVerified);
      el.emailVerifyBadge.classList.toggle('is-unverified', !isVerified);
    }

    if (el.authMethodsText) {
      el.authMethodsText.textContent = hasEmailPass
        ? 'Manage your password, 8-digit OTP recovery, email status, and session.'
        : 'Connected via Google OAuth. Manage password options and session.';
    }
  }

  function highlightThemeChoice() {
    const saved = window.LazyNotesTheme ? window.LazyNotesTheme.getSavedPreference() : 'system';
    el.themeChoiceBtns.forEach((btn) => {
      const choice = btn.getAttribute('data-theme-choice');
      const active = choice === saved;
      btn.classList.toggle('btn-primary', active);
      btn.classList.toggle('btn-secondary', !active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  async function handleExportJson() {
    if (isExporting || !el.exportJsonBtn) return;
    isExporting = true;
    el.exportJsonBtn.disabled = true;
    el.exportJsonBtn.textContent = 'Preparing JSON Export...';

    try {
      const allNotes = [];
      let page = 1;
      let hasMore = true;
      while (hasMore && page <= 50) {
        const res = await window.LazyNotesCrypto.listDecryptedNotes({ page, pageSize: 25, order: 'newest' });
        if (res && Array.isArray(res.notes)) {
          allNotes.push(...res.notes.filter((n) => !n.corrupted));
        }
        hasMore = Boolean(res && res.pagination && res.pagination.hasMore);
        page += 1;
      }

      const payload = {
        exportedAt: new Date().toISOString(),
        application: 'Lazy Notes',
        noteCount: allNotes.length,
        notes: allNotes
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lazy-notes-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported ${allNotes.length} decrypted note(s) as JSON.`);
    } catch (err) {
      showToast((err && err.message) || 'Could not export notes right now.');
    } finally {
      isExporting = false;
      el.exportJsonBtn.disabled = false;
      el.exportJsonBtn.textContent = 'Export All Notes (JSON)';
    }
  }

  function bindEvents() {
    const openFilePicker = () => {
      if (el.avatarFileInput) {
        el.avatarFileInput.value = '';
        el.avatarFileInput.click();
      }
    };

    if (el.uploadAvatarBtn) {
      el.uploadAvatarBtn.addEventListener('click', openFilePicker);
    }
    if (el.avatarTrigger) {
      el.avatarTrigger.addEventListener('click', openFilePicker);
    }

    if (el.avatarFileInput) {
      el.avatarFileInput.addEventListener('change', async () => {
        const file = el.avatarFileInput.files && el.avatarFileInput.files[0];
        if (!file) return;
        setAlert(el.profileError, '');
        setAlert(el.profileSuccess, '');
        if (el.avatarStatus) el.avatarStatus.textContent = 'Processing photo...';

        try {
          const dataUrl = await processAvatarFile(file);
          pendingAvatarUrl = dataUrl;
          hasUnsavedAvatarChange = true;
          renderAvatarPreview(pendingAvatarUrl, currentDisplayName, currentEmail);
          if (el.avatarStatus) {
            el.avatarStatus.textContent = `Selected "${file.name}" — click Save Profile Changes to apply.`;
          }
        } catch (err) {
          setAlert(el.profileError, (err && err.message) || 'Could not process the selected photo.');
          if (el.avatarStatus) el.avatarStatus.textContent = DEFAULT_AVATAR_HINT;
        }
      });
    }

    if (el.clearAvatarBtn) {
      el.clearAvatarBtn.addEventListener('click', () => {
        setAlert(el.profileError, '');
        setAlert(el.profileSuccess, '');
        pendingAvatarUrl = '';
        hasUnsavedAvatarChange = true;
        if (el.avatarFileInput) el.avatarFileInput.value = '';
        renderAvatarPreview('', currentDisplayName, currentEmail);
        if (el.avatarStatus) {
          el.avatarStatus.textContent = 'Photo removed — click Save Profile Changes to apply.';
        }
      });
    }

    if (el.profileForm) {
      el.profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAlert(el.profileError, '');
        setAlert(el.profileSuccess, '');

        const fullName = el.displayNameInput ? el.displayNameInput.value.trim() : '';
        const avatarUrl = pendingAvatarUrl;

        if (el.profileSaveBtn) {
          el.profileSaveBtn.disabled = true;
          el.profileSaveBtn.textContent = 'Saving...';
        }
        try {
          await window.LazyNotesAuth.updateProfile({ fullName, avatarUrl });
          hasUnsavedAvatarChange = false;
          if (el.avatarStatus) el.avatarStatus.textContent = DEFAULT_AVATAR_HINT;
          setAlert(el.profileSuccess, 'Profile updated successfully.');
          showToast('Profile saved.');
        } catch (err) {
          setAlert(el.profileError, (err && err.message) || 'Could not save profile.');
        } finally {
          if (el.profileSaveBtn) {
            el.profileSaveBtn.disabled = false;
            el.profileSaveBtn.textContent = 'Save Profile Changes';
          }
        }
      });
    }

    // Helpers: mask email, password strength, modal open/close
    const maskEmail = (email) => {
      const clean = String(email || '').trim();
      const at = clean.indexOf('@');
      if (at <= 0) return clean;
      const local = clean.slice(0, at);
      const domain = clean.slice(at + 1);
      const vis = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
      return `${vis}${'*'.repeat(Math.max(2, Math.min(5, local.length - vis.length)))}@${domain}`;
    };

    const bindStrengthMeter = (input, bar, label) => {
      if (!input || !bar || !label) return;
      input.addEventListener('input', () => {
        const val = String(input.value || '');
        if (!val) {
          bar.className = 'sec-strength-bar';
          label.textContent = '';
          return;
        }
        let score = 0;
        if (val.length >= 8) score += 1;
        if (val.length >= 12) score += 1;
        if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score += 1;
        if (/\d/.test(val)) score += 1;
        if (/[^A-Za-z0-9]/.test(val)) score += 1;
        const map =
          score <= 1
            ? ['is-weak', 'Weak']
            : score === 2
              ? ['is-fair', 'Fair']
              : score === 3
                ? ['is-good', 'Good']
                : ['is-strong', 'Strong'];
        bar.className = `sec-strength-bar ${map[0]}`;
        label.textContent = map[1];
      });
    };
    bindStrengthMeter(el.newPassInput, el.changeStrengthBar, el.changeStrengthLabel);
    bindStrengthMeter(el.otpNewPassInput, el.otpStrengthBar, el.otpStrengthLabel);

    // Password visibility toggles inside settings modals
    document.querySelectorAll('[data-sec-toggle-pass]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-sec-toggle-pass');
        const input = id ? document.getElementById(id) : null;
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        const label = show ? 'Hide password' : 'Show password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
      });
    });

    // Modal close buttons & backdrop clicks
    const closeSecModal = (modalEl) => {
      if (!modalEl) return;
      modalEl.hidden = true;
    };
    document.querySelectorAll('[data-close-sec-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-close-sec-modal');
        closeSecModal(id ? document.getElementById(id) : null);
      });
    });
    [el.changePwModal, el.otpResetModal, el.signoutModal].forEach((modalEl) => {
      if (!modalEl) return;
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) closeSecModal(modalEl);
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      [el.changePwModal, el.otpResetModal, el.signoutModal].forEach((m) => {
        if (m && !m.hidden) closeSecModal(m);
      });
    });

    // 1. Change / Set Password modal
    if (el.openChangePwBtn && el.changePwModal) {
      el.openChangePwBtn.addEventListener('click', () => {
        setAlert(el.passwordError, '');
        setAlert(el.passwordSuccess, '');
        if (el.passwordForm) el.passwordForm.reset();
        if (el.changeStrengthBar) el.changeStrengthBar.className = 'sec-strength-bar';
        if (el.changeStrengthLabel) el.changeStrengthLabel.textContent = '';
        el.changePwModal.hidden = false;
        window.requestAnimationFrame(() => {
          const target = currentHasEmailPass ? el.currentPassInput : el.newPassInput;
          if (target) target.focus();
        });
      });
    }

    if (el.passwordForm) {
      el.passwordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAlert(el.passwordError, '');
        setAlert(el.passwordSuccess, '');

        const currentPass = el.currentPassInput ? el.currentPassInput.value : '';
        const newPass = el.newPassInput ? el.newPassInput.value : '';
        const confirmPass = el.confirmPassInput ? el.confirmPassInput.value : '';

        if (currentHasEmailPass && !currentPass) {
          setAlert(el.passwordError, 'Please enter your current password.');
          return;
        }
        if (newPass.length < 8) {
          setAlert(el.passwordError, 'New password must be at least 8 characters long.');
          return;
        }
        if (newPass !== confirmPass) {
          setAlert(el.passwordError, 'New passwords do not match.');
          return;
        }

        if (el.passwordSaveBtn) {
          el.passwordSaveBtn.disabled = true;
          el.passwordSaveBtn.textContent = 'Updating...';
        }
        try {
          if (currentHasEmailPass) {
            await window.LazyNotesAuth.reauthenticateWithPassword(currentPass);
          }
          await window.LazyNotesAuth.updatePassword(newPass);
          el.passwordForm.reset();
          if (el.changeStrengthBar) el.changeStrengthBar.className = 'sec-strength-bar';
          if (el.changeStrengthLabel) el.changeStrengthLabel.textContent = '';
          closeSecModal(el.changePwModal);
          showToast('Password updated successfully.');
        } catch (err) {
          setAlert(el.passwordError, (err && err.message) || 'Could not update password.');
        } finally {
          if (el.passwordSaveBtn) {
            el.passwordSaveBtn.disabled = false;
            el.passwordSaveBtn.textContent = 'Update Password';
          }
        }
      });
    }

    // 2. Reset Password via 8-digit OTP modal (uses shared LazyNotesOtpUI component)
    const showOtpStep = (stepEl) => {
      [el.otpStepSend, el.otpStepVerify, el.otpStepPassword].forEach((s) => {
        if (s) s.hidden = s !== stepEl;
      });
    };

    let settingsOtpUi = null;
    let isSettingsVerifying = false;

    const performSettingsOtpVerify = async (token) => {
      if (isSettingsVerifying || !settingsOtpUi) return;
      if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(token)) {
        settingsOtpUi.showError(`Please enter all ${OTP_LENGTH} digits from your email.`);
        settingsOtpUi.focusFirstEmpty();
        return;
      }
      isSettingsVerifying = true;
      settingsOtpUi.clearFeedback();
      settingsOtpUi.setLoading(true);
      let verified = false;
      try {
        await window.LazyNotesAuth.verifyRecoveryOtp({ email: currentEmail, token });
        verified = true;
        settingsOtpUi.showSuccess();
        window.setTimeout(() => {
          settingsOtpUi.clearDigits();
          showOtpStep(el.otpStepPassword);
          if (el.otpNewPassInput) el.otpNewPassInput.focus();
        }, 620);
      } catch (err) {
        const fallbackMsg =
          window.LazyNotesAuth && typeof window.LazyNotesAuth.mapOtpError === 'function'
            ? window.LazyNotesAuth.mapOtpError(err)
            : "That code didn't work. Check it or request a new one.";
        settingsOtpUi.showError((err && err.message) || fallbackMsg);
        settingsOtpUi.focusFirst();
      } finally {
        isSettingsVerifying = false;
        if (!verified) settingsOtpUi.setLoading(false);
      }
    };

    if (el.otpStepVerify && window.LazyNotesOtpUI) {
      settingsOtpUi = window.LazyNotesOtpUI.mount(el.otpStepVerify, {
        length: OTP_LENGTH,
        onComplete: performSettingsOtpVerify
      });
    }

    if (el.openOtpResetBtn && el.otpResetModal) {
      el.openOtpResetBtn.addEventListener('click', () => {
        const masked = maskEmail(currentEmail);
        if (el.otpMaskedEmail) el.otpMaskedEmail.textContent = masked;
        if (el.otpMaskedEmail2) el.otpMaskedEmail2.textContent = masked;
        setAlert(el.otpSendError, '');
        setAlert(el.otpPwError, '');
        if (settingsOtpUi) {
          settingsOtpUi.clearDigits();
          settingsOtpUi.clearFeedback();
          settingsOtpUi.stopCooldown();
          settingsOtpUi.setLoading(false);
        }
        if (el.otpPwForm) el.otpPwForm.reset();
        if (el.otpStrengthBar) el.otpStrengthBar.className = 'sec-strength-bar';
        if (el.otpStrengthLabel) el.otpStrengthLabel.textContent = '';
        showOtpStep(el.otpStepSend);
        el.otpResetModal.hidden = false;
      });
    }

    const sendSettingsOtp = async (triggerBtn, isResend) => {
      if (!currentEmail) {
        if (isResend && settingsOtpUi) settingsOtpUi.showError('No registered email address found.');
        else setAlert(el.otpSendError, 'No registered email address found.');
        return;
      }
      if (triggerBtn && !isResend) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = 'Sending...';
      } else if (triggerBtn) {
        triggerBtn.disabled = true;
      }
      if (isResend && settingsOtpUi) settingsOtpUi.clearFeedback();
      else setAlert(el.otpSendError, '');
      try {
        await window.LazyNotesAuth.sendRecoveryOtp(currentEmail);
        showOtpStep(el.otpStepVerify);
        if (settingsOtpUi) {
          settingsOtpUi.clearDigits();
          settingsOtpUi.startCooldown(60);
          if (isResend) {
            settingsOtpUi.triggerResendAnim();
            settingsOtpUi.showInfo('New code sent! Check your inbox.');
          }
          window.requestAnimationFrame(() => settingsOtpUi.focusFirst());
        }
      } catch (err) {
        const msg = (err && err.message) || 'Could not send OTP right now.';
        if (isResend && settingsOtpUi) settingsOtpUi.showError(msg);
        else setAlert(el.otpSendError, msg);
        if (err && typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0 && settingsOtpUi) {
          settingsOtpUi.startCooldown(err.retryAfterSeconds);
        } else if (triggerBtn && isResend) {
          triggerBtn.disabled = false;
        }
      } finally {
        if (triggerBtn && !isResend) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = 'Send 8-Digit OTP';
        }
      }
    };

    if (el.otpSendBtn) {
      el.otpSendBtn.addEventListener('click', () => sendSettingsOtp(el.otpSendBtn, false));
    }
    if (el.otpResendBtn) {
      el.otpResendBtn.addEventListener('click', () => {
        if (settingsOtpUi && settingsOtpUi.isCooldownActive()) return;
        sendSettingsOtp(el.otpResendBtn, true);
      });
    }

    if (el.otpVerifyForm) {
      el.otpVerifyForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (settingsOtpUi) performSettingsOtpVerify(settingsOtpUi.getValue());
      });
    }

    if (el.otpPwForm) {
      el.otpPwForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAlert(el.otpPwError, '');
        const newPass = el.otpNewPassInput ? el.otpNewPassInput.value : '';
        const confirmPass = el.otpConfirmPassInput ? el.otpConfirmPassInput.value : '';
        if (newPass.length < 8) {
          setAlert(el.otpPwError, 'New password must be at least 8 characters long.');
          return;
        }
        if (newPass !== confirmPass) {
          setAlert(el.otpPwError, 'New passwords do not match.');
          return;
        }
        if (el.otpPwSaveBtn) {
          el.otpPwSaveBtn.disabled = true;
          el.otpPwSaveBtn.textContent = 'Saving...';
        }
        try {
          await window.LazyNotesAuth.updatePassword(newPass);
          el.otpPwForm.reset();
          closeSecModal(el.otpResetModal);
          showToast('Password reset successfully.');
        } catch (err) {
          setAlert(el.otpPwError, (err && err.message) || 'Could not save new password.');
        } finally {
          if (el.otpPwSaveBtn) {
            el.otpPwSaveBtn.disabled = false;
            el.otpPwSaveBtn.textContent = 'Save New Password';
          }
        }
      });
    }

    // 3. Sign Out Confirmation Modal
    if (el.logoutBtn && el.signoutModal) {
      el.logoutBtn.addEventListener('click', () => {
        el.signoutModal.hidden = false;
      });
    }
    if (el.signoutConfirmBtn) {
      el.signoutConfirmBtn.addEventListener('click', () => {
        el.signoutConfirmBtn.disabled = true;
        el.signoutConfirmBtn.textContent = 'Signing out...';
        window.LazyNotesShell.handleLogout();
      });
    }

    el.themeChoiceBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const choice = btn.getAttribute('data-theme-choice') || 'system';
        if (window.LazyNotesTheme) {
          window.LazyNotesTheme.applyThemePreference(choice, { persist: true });
        }
        highlightThemeChoice();
      });
    });

    if (el.exportJsonBtn) {
      el.exportJsonBtn.addEventListener('click', handleExportJson);
    }

    // Hold-to-Delete Account Button -> opens verification modal after holding 1.5s
    if (el.openDeleteBtn && el.deleteModal) {
      const HOLD_DURATION_MS = 1500;
      const DEFAULT_LABEL = 'Hold to Delete Account';
      const DEFAULT_HINT = 'Press and hold for 1.5 seconds to continue.';

      let holdRafId = 0;
      let holdStartTs = 0;
      let holding = false;
      let holdCompleted = false;
      let activePointerId = null;
      let hintResetTimer = 0;

      const setProgress = (p) => {
        const clamped = Math.max(0, Math.min(1, p));
        el.openDeleteBtn.style.setProperty('--hold-progress', clamped.toFixed(4));
      };

      const resetHintLater = (warnText) => {
        if (!el.holdDeleteHint) return;
        window.clearTimeout(hintResetTimer);
        el.holdDeleteHint.textContent = warnText;
        el.holdDeleteHint.classList.add('is-warn');
        hintResetTimer = window.setTimeout(() => {
          if (!el.holdDeleteHint) return;
          el.holdDeleteHint.textContent = DEFAULT_HINT;
          el.holdDeleteHint.classList.remove('is-warn');
        }, 2200);
      };

      const openDeleteModal = () => {
        setAlert(el.deleteError, '');
        if (el.deleteForm) el.deleteForm.reset();
        el.deleteModal.hidden = false;
      };

      const cancelHold = (showShortTapHint) => {
        const elapsed = holding ? performance.now() - holdStartTs : 0;
        if (holdRafId) {
          window.cancelAnimationFrame(holdRafId);
          holdRafId = 0;
        }
        const wasHolding = holding;
        holding = false;
        activePointerId = null;
        el.openDeleteBtn.classList.remove('is-holding', 'is-complete');
        setProgress(0);
        if (el.holdDeleteLabel) el.holdDeleteLabel.textContent = DEFAULT_LABEL;

        if (wasHolding && !holdCompleted && showShortTapHint && elapsed < HOLD_DURATION_MS) {
          el.openDeleteBtn.classList.remove('is-nudge');
          void el.openDeleteBtn.offsetWidth;
          el.openDeleteBtn.classList.add('is-nudge');
          resetHintLater('Keep holding for 1.5 seconds to delete your account.');
        }
      };

      const tickHold = (now) => {
        if (!holding) return;
        const elapsed = now - holdStartTs;
        const progress = Math.min(1, elapsed / HOLD_DURATION_MS);
        setProgress(progress);

        if (el.holdDeleteLabel) {
          el.holdDeleteLabel.textContent =
            progress < 0.7 ? 'Keep Holding...' : 'Almost There...';
        }

        if (progress >= 1) {
          holding = false;
          holdCompleted = true;
          holdRafId = 0;
          el.openDeleteBtn.classList.remove('is-holding');
          el.openDeleteBtn.classList.add('is-complete');
          if (el.holdDeleteLabel) el.holdDeleteLabel.textContent = 'Confirm Deletion';

          window.setTimeout(() => {
            el.openDeleteBtn.classList.remove('is-complete');
            setProgress(0);
            if (el.holdDeleteLabel) el.holdDeleteLabel.textContent = DEFAULT_LABEL;
            holdCompleted = false;
            openDeleteModal();
          }, 180);
          return;
        }

        holdRafId = window.requestAnimationFrame(tickHold);
      };

      const startHold = () => {
        if (holding || isDeleting || !el.deleteModal.hidden) return;
        holdCompleted = false;
        holding = true;
        holdStartTs = performance.now();
        el.openDeleteBtn.classList.remove('is-nudge', 'is-complete');
        el.openDeleteBtn.classList.add('is-holding');
        if (el.holdDeleteLabel) el.holdDeleteLabel.textContent = 'Keep Holding...';
        if (el.holdDeleteHint) {
          window.clearTimeout(hintResetTimer);
          el.holdDeleteHint.textContent = 'Release to cancel.';
          el.holdDeleteHint.classList.remove('is-warn');
        }
        holdRafId = window.requestAnimationFrame(tickHold);
      };

      el.openDeleteBtn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        activePointerId = e.pointerId;
        if (typeof el.openDeleteBtn.setPointerCapture === 'function') {
          try {
            el.openDeleteBtn.setPointerCapture(e.pointerId);
          } catch (_) {
            // Ignore capture errors on synthetic events
          }
        }
        startHold();
      });

      const handlePointerEnd = (e) => {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        cancelHold(true);
      };
      el.openDeleteBtn.addEventListener('pointerup', handlePointerEnd);
      el.openDeleteBtn.addEventListener('pointercancel', handlePointerEnd);
      el.openDeleteBtn.addEventListener('lostpointercapture', () => cancelHold(false));

      // Keyboard accessibility: hold Space or Enter for 1.5s
      el.openDeleteBtn.addEventListener('keydown', (e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (e.repeat) return;
        startHold();
      });
      el.openDeleteBtn.addEventListener('keyup', (e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        cancelHold(true);
      });
      el.openDeleteBtn.addEventListener('blur', () => cancelHold(false));
      el.openDeleteBtn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    if (el.deleteCancelBtn && el.deleteModal) {
      el.deleteCancelBtn.addEventListener('click', () => {
        if (isDeleting) return;
        el.deleteModal.hidden = true;
      });
    }
    if (el.deleteForm) {
      el.deleteForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isDeleting) return;
        setAlert(el.deleteError, '');

        const confirmation = el.deleteConfirmInput ? el.deleteConfirmInput.value.trim() : '';
        const currentPassword = el.deletePasswordInput ? el.deletePasswordInput.value : '';

        if (confirmation !== 'DELETE') {
          setAlert(el.deleteError, 'Please type DELETE in all caps to confirm.');
          return;
        }

        isDeleting = true;
        if (el.deleteCancelBtn) el.deleteCancelBtn.disabled = true;
        if (el.deleteSubmitBtn) {
          el.deleteSubmitBtn.disabled = true;
          el.deleteSubmitBtn.textContent = 'Deleting Account...';
        }
        try {
          await window.LazyNotesAuth.deleteAccount({ confirmation, currentPassword });
          window.location.replace('index.html');
        } catch (err) {
          setAlert(el.deleteError, (err && err.message) || 'Account deletion failed. Please try again.');
          isDeleting = false;
          if (el.deleteCancelBtn) el.deleteCancelBtn.disabled = false;
          if (el.deleteSubmitBtn) {
            el.deleteSubmitBtn.disabled = false;
            el.deleteSubmitBtn.textContent = 'Permanently Delete';
          }
        }
      });
    }
  }

  async function init() {
    const snapshot = await window.LazyNotesRouter.requireAuth();
    if (!snapshot) return;

    window.LazyNotesShell.mount({
      activePage: 'settings',
      pageTitle: 'Account Settings',
      snapshot
    });

    renderProfile(snapshot);
    highlightThemeChoice();
    bindEvents();

    window.LazyNotesAuth.subscribe((nextSnap) => {
      if (nextSnap && nextSnap.isAuthenticated) {
        renderProfile(nextSnap);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
