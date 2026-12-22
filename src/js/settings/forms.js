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

function centralModalHandlersBound() {
  return document.documentElement?.dataset?.modalCloseHandlersBound === 'true';
}

/**
 * Unsaved-changes veto for the profile edit modal. Installed on the dialog as
 * `_mayClose`, which closeModal() consults, so every dismissal path -- the
 * local X / Cancel / overlay handlers and the shared stack's Escape handler --
 * asks the same question before discarding a typed value. A confirmed discard
 * (or a clean form) clears the baselines; a cancelled warning returns false and
 * leaves the modal open so the typed text is preserved.
 */
function mayCloseEditModal() {
  const dirty = isSlotDirty('edit-modal-input', document.getElementById('edit-input')?.value)
    || isSlotDirty('edit-modal-password', document.getElementById('current-password')?.value);
  if (!mayDiscard(dirty, (message) => window.confirm(message))) return false;
  clearBaseline('edit-modal-input');
  clearBaseline('edit-modal-password');
  return true;
}

function requestCloseModal(modal) {
  if (!modal) return;
  if (modal.id === 'edit-modal') {
    // The guarded close: closeModal() runs the _mayClose veto above and hands
    // focus back to the opener instead of leaving keyboard users on <body>.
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
    // The shared stack closes the Edit dialog through closeModal(), which
    // consults this veto before hiding the dialog.
    const editModal = document.getElementById('edit-modal');
    if (editModal) editModal._mayClose = mayCloseEditModal;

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

    // When the shared Escape/Tab handlers are bound they already own overlay
    // and [data-close] dismissal. Binding these again would run two close paths
    // for one click, so a cancelled unsaved-changes warning could be
    // overridden by the central close that follows.
    if (!centralModalHandlersBound()) {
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
    }

    // Without the shared handlers (hosts/tests that only set up the forms)
    // #edit-modal would have no Escape path: route it through the same guarded
    // close as X / Cancel / overlay so a typed value is never discarded
    // without the unsaved-changes warning.
    document.addEventListener('keydown', (e) => {
        if (centralModalHandlersBound()) return;
        if (e.key !== 'Escape') return;
        const modal = document.getElementById('edit-modal');
        if (!modal || modal.classList.contains('hidden')) return;
        e.preventDefault();
        requestCloseModal(modal);
    });

    setup2FAListeners();
}