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
            btn.closest('.modal')?.classList.add('hidden');
        });
    });

    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', () => {
            overlay.closest('.modal')?.classList.add('hidden');
        });
    });

    setup2FAListeners();
}