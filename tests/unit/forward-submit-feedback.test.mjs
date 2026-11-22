// Bounded regression: the Forward modal's confirm button fired an async
// forwardMessage() request on every click with no in-flight guard. A slow
// network / impatient double-click therefore duplicated the forwarded message
// and gave no visual acknowledgement until the request settled. Scalar /
// boolean assertions against a controlled promise gate only -- no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const { Window } = await import('happy-dom');
const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });
globalThis.AppState = { servers: [], channels: {} };

const { showForwardModal } = await import('../../src/js/features/forward.js');

async function open() {
    toasts.length = 0;
    globalThis.PlexiAPI = {
        getDMChannels: async () => [{ id: 'dm-1', name: 'General' }],
        forwardMessage: () => { throw new Error('forwardMessage must be stubbed per test'); },
    };
    await showForwardModal({ id: 'm1', author_username: 'u', content: 'c' });
    document.getElementById('forward-target').value = 'dm-1';
    return document.getElementById('confirm-forward-btn');
}

test('rapid repeated Forward clicks issue a single forwardMessage request', async () => {
    const btn = await open();
    let calls = 0;
    const resolvers = [];
    globalThis.PlexiAPI.forwardMessage = () => {
        calls += 1;
        return new Promise((resolve) => resolvers.push(resolve));
    };

    // Two clicks before the first request settles: the old code had no guard.
    const first = btn.onclick();
    const second = btn.onclick();
    const callsAfterDoubleClick = calls;
    const disabledWhileInFlight = btn.disabled;

    resolvers.forEach((resolve) => resolve({}));
    await Promise.all([first, second]);

    assert.equal(callsAfterDoubleClick, 1, 'a second click while one is in flight must not forward again');
    assert.equal(disabledWhileInFlight, true, 'button exposes an in-progress state while forwarding');
    assert.equal(btn.disabled, false, 'button is re-enabled once the request settles');
});

test('success and failure paths keep their feedback after the guard is added', async () => {
    // Success: confirmation toast + modal closes.
    const btnA = await open();
    globalThis.PlexiAPI.forwardMessage = async () => ({});
    await btnA.onclick();
    assert.equal(toasts.some((t) => t.message.includes('forwarded') && t.type === 'success'), true);
    assert.equal(document.getElementById('forward-modal').classList.contains('hidden'), true);

    // Failure: inline error is shown, modal stays open, button is re-usable.
    const btnB = await open();
    globalThis.PlexiAPI.forwardMessage = async () => ({ error: { message: 'nope' } });
    await btnB.onclick();
    assert.equal(document.getElementById('forward-error').textContent, 'nope');
    assert.equal(document.getElementById('forward-modal').classList.contains('hidden'), false);
    assert.equal(btnB.disabled, false, 'a refused forward releases the guard');

    globalThis.PlexiAPI.forwardMessage = async () => ({});
    await btnB.onclick();
    assert.equal(toasts.some((t) => t.type === 'success'), true, 'a later click still forwards');
});
