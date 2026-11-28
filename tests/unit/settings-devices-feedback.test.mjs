/**
 * Feedback completeness for the Account settings device actions.
 *
 * `renameDevice` / `revokeDevice` already confirm success and handle `{error}`
 * responses, but PlexiAPI also *throws* on a fetch failure. Without a catch a
 * refused write was silently swallowed (unhandled rejection, no toast, no
 * explanation). They also left their buttons enabled during the round-trip, so
 * a double-click could schedule two writes. These tests assert on scalar /
 * attribute values only -- toast text/kind, disabled and aria-busy -- never a
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
globalThis.prompt = () => 'workstation';
window.prompt = globalThis.prompt;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;

let toasts = [];
window.showToast = (msg, kind) => { toasts.push({ msg: String(msg), kind: String(kind) }); };
globalThis.showToast = window.showToast;

const { renameDevice, revokeDevice } = await import(
    '../../src/js/settings/sessions/devices.js'
);

const settle = () => new Promise((r) => setImmediate(r));

function renameBtn() {
    document.body.innerHTML =
        '<button type="button" class="rename-device-btn" data-device-id="7" data-device-name="laptop">Rename</button>';
    return document.querySelector('.rename-device-btn');
}
function revokeBtn() {
    document.body.innerHTML =
        '<button type="button" class="revoke-device-btn" data-device-id="9">Forget</button>';
    return document.querySelector('.revoke-device-btn');
}

test('a thrown network error while renaming a device shows an error toast', async () => {
    toasts = [];
    const btn = renameBtn();
    const original = PlexiAPI.renameDevice;
    PlexiAPI.renameDevice = async () => { throw new Error('network down'); };
    try {
        // Swallow any pre-fix rejection so the assertion below is the failure.
        try { await renameDevice('7', 'laptop', btn); } catch { /* pre-fix path */ }
        const errors = toasts.filter((t) => t.kind === 'error');
        assert.equal(errors.length, 1, 'a refused rename must tell the user it failed');
        assert.match(errors[0].msg, /failed to rename device/i);
        assert.equal(btn.disabled, false, 'button re-enabled after the failure');
        assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after the failure');
    } finally {
        PlexiAPI.renameDevice = original;
    }
});

test('a thrown network error while forgetting a device shows an error toast', async () => {
    toasts = [];
    const btn = revokeBtn();
    const original = PlexiAPI.revokeDevice;
    PlexiAPI.revokeDevice = async () => { throw new Error('network down'); };
    try {
        try { await revokeDevice('9', btn); } catch { /* pre-fix path */ }
        const errors = toasts.filter((t) => t.kind === 'error');
        assert.equal(errors.length, 1, 'a refused forget must tell the user it failed');
        assert.match(errors[0].msg, /failed to forget device/i);
        assert.equal(btn.disabled, false, 'button re-enabled after the failure');
        assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after the failure');
    } finally {
        PlexiAPI.revokeDevice = original;
    }
});

test('a device rename disables and marks the button busy during the write', async () => {
    toasts = [];
    const btn = renameBtn();
    const original = PlexiAPI.renameDevice;
    let release;
    const gate = new Promise((r) => { release = r; });
    let calls = 0;
    PlexiAPI.renameDevice = async () => { calls++; await gate; return {}; };
    try {
        const pending = renameDevice('7', 'laptop', btn);
        await settle();
        assert.equal(btn.disabled, true, 'button disabled while the save is in flight');
        assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state announced while saving');

        // A second click while busy must not issue another write.
        await renameDevice('7', 'laptop', btn);
        assert.equal(calls, 1, 'double submit did not fire a second rename');

        release();
        await pending;
        assert.equal(btn.disabled, false, 'button re-enabled after success');
        assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after success');
        const successes = toasts.filter((t) => t.kind === 'success');
        assert.equal(successes.length, 1, 'success is confirmed to the user');
    } finally {
        PlexiAPI.renameDevice = original;
    }
});
