/**
 * Lazy Notes — Transparent Encryption Client (`notes-crypto` Edge Function Bridge)
 *
 * Automatically initializes per-user server-managed AES-256-GCM envelope encryption
 * in the background right after authentication (Google OAuth or Email/Password).
 *
 * Security Invariants:
 * - Zero encryption passphrases or vault unlock prompts.
 * - Zero raw keys or wrapped keys ever stored in browser memory or storage.
 * - Never queries `public.user_encryption_keys` directly from the frontend.
 * - Clears state immediately on logout or account switch.
 */

(() => {
  'use strict';

  const cryptoState = {
    initializedForUserId: null,
    inflightInit: null
  };

  async function invokeNotesCrypto(body) {
    if (!window.LazyNotesBackend || typeof window.LazyNotesBackend.getClient !== 'function') {
      throw new Error('Backend client is not initialized.');
    }

    const client = window.LazyNotesBackend.getClient();
    const {
      data: { session },
      error: sessionError
    } = await client.auth.getSession();

    if (sessionError || !session || !session.access_token) {
      const authErr = new Error('Please sign in to access encrypted study notes.');
      authErr.code = 'UNAUTHORIZED';
      authErr.requiresAuth = true;
      throw authErr;
    }

    const { data, error } = await client.functions.invoke('notes-crypto', {
      body,
      headers: {
        Authorization: `Bearer ${session.access_token}`
      }
    });

    if (error) {
      let message = 'Unable to complete secure note operation. Please try again.';
      let code = 'ENCRYPTION_ERROR';
      let requiresAuth = false;

      if (error.context && typeof error.context.json === 'function') {
        const status = typeof error.context.status === 'number' ? error.context.status : 0;
        try {
          const parsed = await error.context.json();
          if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
            message = parsed.error.trim();
          }
          if (parsed && parsed.code) code = parsed.code;
        } catch {
          // ignore
        }
        if (status === 401 || code === 'UNAUTHORIZED') {
          requiresAuth = true;
          code = 'UNAUTHORIZED';
        }
      }

      const err = new Error(message);
      err.code = code;
      err.requiresAuth = requiresAuth;
      throw err;
    }

    if (!data || !data.success) {
      const err = new Error((data && data.error) || 'Encryption service returned an invalid response.');
      err.code = (data && data.code) || 'ENCRYPTION_ERROR';
      throw err;
    }

    return data;
  }

  /**
   * Silently provisions or verifies the authenticated user's wrapped DEK on the server.
   * Deduplicates concurrent calls for the same user session.
   */
  async function ensureKeyReady(userId) {
    if (!userId) return null;
    if (cryptoState.initializedForUserId === userId) {
      return { ready: true };
    }
    if (cryptoState.inflightInit) {
      return cryptoState.inflightInit;
    }

    cryptoState.inflightInit = invokeNotesCrypto({ action: 'ensure-key' })
      .then((res) => {
        cryptoState.initializedForUserId = userId;
        return res;
      })
      .finally(() => {
        cryptoState.inflightInit = null;
      });

    return cryptoState.inflightInit;
  }

  async function saveEncryptedNote(bundle, options = {}) {
    if (!bundle || !bundle.meta || !bundle.notes) {
      throw new Error('No study notes available to save.');
    }
    return invokeNotesCrypto({
      action: 'save-note',
      payload: {
        meta: bundle.meta,
        notes: bundle.notes
      },
      isFavourite: Boolean(options.isFavourite)
    });
  }

  async function listDecryptedNotes(options = {}) {
    const body =
      typeof options === 'number'
        ? { action: 'list-notes', page: 1, pageSize: options }
        : {
            action: 'list-notes',
            page: options.page || 1,
            pageSize: options.pageSize || 12,
            favouritesOnly: Boolean(options.favouritesOnly),
            order: options.order === 'oldest' ? 'oldest' : 'newest'
          };
    return invokeNotesCrypto(body);
  }

  async function getDecryptedNote(noteId) {
    return invokeNotesCrypto({ action: 'get-note', noteId });
  }

  async function updateEncryptedNote(noteId, bundle) {
    if (!noteId || !bundle || !bundle.meta || !bundle.notes) {
      throw new Error('Invalid note update payload.');
    }
    return invokeNotesCrypto({
      action: 'update-note',
      noteId,
      payload: {
        meta: bundle.meta,
        notes: bundle.notes
      }
    });
  }

  async function toggleFavouriteNote(noteId, isFavourite) {
    return invokeNotesCrypto({
      action: 'toggle-favourite',
      noteId,
      isFavourite: Boolean(isFavourite)
    });
  }

  async function deleteEncryptedNote(noteId) {
    return invokeNotesCrypto({ action: 'delete-note', noteId });
  }

  async function getGenerationQuota() {
    return invokeNotesCrypto({ action: 'get-quota' });
  }

  function resetCryptoState() {
    cryptoState.initializedForUserId = null;
    cryptoState.inflightInit = null;
  }

  function init() {
    if (!window.LazyNotesAuth || typeof window.LazyNotesAuth.subscribe !== 'function') return;

    window.LazyNotesAuth.subscribe((snapshot, eventName) => {
      if (eventName === 'SIGNED_OUT' || !snapshot.isAuthenticated || !snapshot.user) {
        resetCryptoState();
        return;
      }

      const currentUserId = snapshot.user.id;
      if (cryptoState.initializedForUserId && cryptoState.initializedForUserId !== currentUserId) {
        resetCryptoState();
      }

      // Silently initialize encryption key in background after login
      ensureKeyReady(currentUserId).catch(() => {
        // Non-blocking on page load; will retry cleanly on explicit note save/read
      });
    });
  }

  document.addEventListener('DOMContentLoaded', init);

  window.LazyNotesCrypto = {
    ensureKeyReady,
    saveEncryptedNote,
    listDecryptedNotes,
    getDecryptedNote,
    updateEncryptedNote,
    toggleFavouriteNote,
    deleteEncryptedNote,
    getGenerationQuota,
    resetCryptoState
  };
})();
