/**
 * Settings Module - Forms
 * @module settings/forms
 */

import { showEditModal, handleEditSubmit } from './profile/edit.js';
import { handleStatusSubmit } from './profile/status.js';
import { handlePresenceSubmit } from './profile/status.js';
import { showPasswordModal } from './profile/edit.js';
import { copyUserId } from './profile/status.js';
import { setup2FAListeners } from './security/twofa.js';
import {
  isSlotDirty,
  mayDiscard,
  clearBaseline,
} from './edit-modal-dirty.js';
import { closeModal } from '../ui/modal.js';

/**
 * Close a modal, but not before warning about unsaved edits in the profile edit
 * modal. A confirmed discard (or a clean form) clears the baselines; a cancelled
 * warning leaves the modal open so the typed text is preserved.
 */
function requestCloseModal(modal) {
  if (!modal) return;
  if (modal.id === 'edit-modal') {
    const dirty = isSlotDirty('edit-modal-input', document.getElementById('edit-input')?.value)
      || isSlotDirty('edit-modal-password', document.getElementById('current-password')?.value);
    if (!mayDiscard(dirty, (message) => window.confirm(message))) return;
    clearBaseline('edit-modal-input');
    clearBaseline('edit-modal-password');
  }
  // The Edit dialog must hand focus back to its opener instead of leaving
  // keyboard users on <body>. Other settings modals keep their toggle.
  if (modal.id === 'edit-modal') {
    // Hide the dialog element we were handed directly: the generic close
    // helper looks it up by document id and is a no-op if that lookup fails,
    // which would leave a confirmed/clean dismissal visibly open.
    modal.classList.add('hidden');
    closeModal('edit-modal');
    return;
  }
  modal.classList.add('hidden');
}

/**
 * Sets up all form handlers
 * @function
 * @export
 * @name setupForms
 */
export function setupForms() {
    document.querySelectorAll('[data-edit]').forEach(btn => {
        btn.addEventListener('click', () => {
            const field = btn.dataset.edit;
            showEditModal(field);
        });
    });

    document.getElementById('edit-form')?.addEventListener('submit', handleEditSubmit);
    document.getElementById('status-form')?.addEventListener('submit', handleStatusSubmit);
    document.getElementById('status-emoji-btn')?.addEventListener('click', (e) => {
        const rect = e.target.getBoundingClientRect();
        if (typeof window.EmojiPicker !== 'undefined') {
            window.EmojiPicker.show(rect.left, rect.top, (emoji) => {
                const input = document.getElementById('custom-emoji');
                if (input) input.value = emoji;
            });
        }
    });
    document.getElementById('presence-form')?.addEventListener('submit', handlePresenceSubmit);
    document.getElementById('change-password-btn')?.addEventListener('click', showPasswordModal);
    document.getElementById('copy-user-id-btn')?.addEventListener('click', copyUserId);

    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            requestCloseModal(btn.closest('.modal'));
        });
    });

    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', () => {
            requestCloseModal(overlay.closest('.modal'));
        });
    });

    setup2FAListeners();
}