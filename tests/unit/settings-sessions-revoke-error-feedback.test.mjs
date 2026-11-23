/**
 * Feedback completeness: a rejected revoke (network error) must be surfaced.
 *
 * The session revoke flows disable the button and mount a spinner, then rely on
 * `{error}` responses for their error toast. `PlexiAPI` also *throws* on fetch
 * failures, so with no `catch` those rejections leave the user staring at a
 * spinner that silently resets with no explanation. These tests assert on
 * scalar/boolean values only (toast text and kind), never deep-diffing DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
window.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');
window.renderSpinner = () => '<span class="spinner"></span>';

let toasts = [];
window.showToast = (msg, kind) => { toasts.push({ msg: String(msg), kind: String(kind) }); };
globalThis.showToast = window.showToast;

const { revokeSession, revokeAllSessions } = await import(
    '../../src/js/settings/sessions/index.js'
);

test('a thrown network error while revoking one session shows an error toast', async () => {
    toasts = [];
    document.body.innerHTML = '<button class="revoke-session-btn" data-session-id="42">Revoke</button>';
    const original = PlexiAPI.revokeSession;
    PlexiAPI.revokeSession = async () => { throw new Error('network down'); };
    try {
        // Swallow any pre-fix rejection so the assertion below is the failure.
        try { await revokeSession('42'); } catch { /* pre-fix path */ }
        const errors = toasts.filter((t) => t.kind === 'error');
        assert.equal(errors.length, 1, 'a failed revoke must tell the user it failed');
        assert.match(errors[0].msg, /failed to revoke/i);
    } finally {
        PlexiAPI.revokeSession = original;
    }
});

test('a thrown network error while revoking all sessions shows an error toast', async () => {
    toasts = [];
    const original = PlexiAPI.request;
    PlexiAPI.request = async () => { throw new Error('network down'); };
    try {
        try { await revokeAllSessions(); } catch { /* pre-fix path */ }
        const errors = toasts.filter((t) => t.kind === 'error');
        assert.equal(errors.length, 1, 'a failed revoke-all must tell the user it failed');
        assert.match(errors[0].msg, /failed to revoke/i);
    } finally {
        PlexiAPI.request = original;
    }
});
