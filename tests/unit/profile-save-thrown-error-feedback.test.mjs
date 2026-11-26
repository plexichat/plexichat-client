/**
 * Feedback completeness: a rejected profile save (fetch failure) must be surfaced.
 *
 * showEditProfileModal's submit handler wraps `await PlexiAPI.updateMyProfile()`
 * in try/finally and only renders `{error}` responses. PlexiAPI also *throws*
 * on transport failures, so before the fix that rejection escaped with no
 * toast and no inline error while the saving guard silently reset in finally.
 * Assertions are scalar/boolean only (toast count/kind/text, guard state) --
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentUser: { id: 'u1' } };
window.AppState = globalThis.AppState;
window.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');

const toasts = [];
window.showToast = (msg, kind) => { toasts.push({ msg: String(msg), kind: String(kind) }); };
globalThis.showToast = window.showToast;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;

const { showEditProfileModal } = await import('../../src/js/features/profile.js');

async function openForm() {
    toasts.length = 0;
    PlexiAPI.getUserProfile = async () => ({ profile: {} });
    await showEditProfileModal();
    return document.getElementById('edit-profile-form');
}

test('a thrown network error while saving a profile shows an error toast', async () => {
    const form = await openForm();
    const original = PlexiAPI.updateMyProfile;
    PlexiAPI.updateMyProfile = async () => { throw new Error('network down'); };
    // The pre-fix handler rejects; swallow only that rejection so the
    // assertion below is the reported failure.
    const swallow = () => {};
    process.on('unhandledRejection', swallow);
    try {
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));
        const errors = toasts.filter((t) => t.kind === 'error');
        assert.equal(errors.length, 1, 'a failed profile save must tell the user it failed');
        assert.match(errors[0].msg, /failed to save profile/i);
        assert.equal(
            document.getElementById('edit-profile-modal')._saving,
            false,
            'the finally block must still release the saving guard on a thrown error',
        );
    } finally {
        process.off('unhandledRejection', swallow);
        PlexiAPI.updateMyProfile = original;
    }
});
