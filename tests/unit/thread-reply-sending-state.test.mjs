// Usability regression: submitting a threaded reply cleared the input and then
// awaited PlexiAPI.sendThreadMessage with NO in-panel feedback. The Send button
// stayed enabled and kept its "Send" label for the whole round trip, so the
// user had no idea the reply was in flight (and could double-submit by hitting
// Enter / clicking again). The failure path toasted, but the button still gave
// no state. The reply form now disables the Send button and swaps its label to
// "Sending…" while the call is pending, then restores it in a `finally` so the
// original label returns on both success and failure.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});
globalThis.requestAnimationFrame = (cb) => cb();

const toasts = [];
globalThis.showToast = (msg, tone) => { toasts.push({ msg, tone }); };
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-reply-state' },
    currentUser: { id: 'user-reply-state' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    getThread: async () => ({ name: 'Reply state thread' }),
    getThreadMessages: async () => ({
        messages: [{ author_username: 'alice', content: 'hi', created_at: 1718452800000 }],
    }),
    // Replaced per-send below with a deferred we control, so we can observe the
    // button synchronously while the request is still in flight.
    sendThreadMessage: async () => ({ id: 'm-0' }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const thread = await import('../../src/js/features/thread.js');

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('reply form shows an in-flight sending state and restores the Send button', async () => {
    await thread.openThread('t-reply-state');
    const drawer = document.getElementById('thread-drawer');
    assert.ok(drawer, 'thread drawer rendered');
    const form = drawer.querySelector('#thread-form');
    const input = drawer.querySelector('#thread-input');
    const sendBtn = form.querySelector('button[type="submit"]');
    assert.ok(sendBtn, 'submit button present');
    const initialLabel = sendBtn.textContent.trim();
    assert.equal(initialLabel, 'Send', 'baseline label is Send');

    // --- success path: state visible while the call is pending ---
    let release;
    globalThis.PlexiAPI.sendThreadMessage = () => new Promise((r) => { release = r; });
    input.value = 'first reply';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));

    // Synchronous slice of the handler runs up to the first await.
    assert.equal(sendBtn.disabled, true, 'Send is disabled while the reply is in flight');
    assert.match(sendBtn.textContent, /Sending/, 'Send shows an in-flight sending label');

    release({ id: 'm-1' });
    await tick();
    await tick();
    assert.equal(sendBtn.disabled, false, 'Send re-enabled after a successful reply');
    assert.equal(sendBtn.textContent.trim(), initialLabel, 'original Send label restored on success');

    // --- error path: state is cleared and the draft is preserved ---
    let fail;
    globalThis.PlexiAPI.sendThreadMessage = () => new Promise((_, rej) => { fail = rej; });
    input.value = 'second reply';
    toasts.length = 0;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));

    assert.equal(sendBtn.disabled, true, 'Send is disabled while the failing reply is in flight');
    assert.match(sendBtn.textContent, /Sending/, 'Send shows an in-flight label on the failing path too');

    fail(new Error('parent message deleted'));
    await tick();
    await tick();
    assert.equal(sendBtn.disabled, false, 'Send re-enabled after a failed reply');
    assert.equal(sendBtn.textContent.trim(), initialLabel, 'original Send label restored on failure');
    assert.equal(input.value, 'second reply', 'draft text is preserved after a failed send');
    assert.equal(toasts.length, 1, 'a failure toast is still shown');
    assert.equal(toasts[0].tone, 'error', 'failure toast keeps its error tone');
});
