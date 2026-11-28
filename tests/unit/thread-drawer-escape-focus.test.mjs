// Regression: the thread drawer is an <aside>, not a stacked dialog, so the
// shared modal Escape handler never closes it. Escape pressed in the reply
// composer must dismiss the drawer and hand focus back to the control that
// opened it (the originating message), never leaving focus on <body>.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-escape-focus' },
    currentUser: { id: 'user-escape-focus' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    listChannelThreads: async () => [],
    getThread: async () => ({ name: 'Escape thread' }),
    getThreadMessages: async () => ({ messages: [] }),
    sendThreadMessage: async () => ({ id: 'm-escape' }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { openThread } = await import('../../src/js/features/thread.js');

test('Escape closes the drawer and returns focus to the originating message', async () => {
    const origin = document.createElement('button');
    origin.textContent = 'Reply in thread';
    document.body.appendChild(origin);
    origin.focus();
    assert.equal(document.activeElement === origin, true, 'originating control holds focus before open');

    await openThread('t-escape-focus');

    const drawer = document.getElementById('thread-drawer');
    assert.ok(drawer, 'drawer rendered');
    assert.equal(drawer.classList.contains('open'), true, 'drawer is open');
    const composer = drawer.querySelector('#thread-input');
    assert.ok(composer, 'reply composer present');
    assert.equal(document.activeElement === composer, true, 'focus moved into the composer on open');

    composer.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));

    assert.equal(drawer.classList.contains('open'), false, 'Escape closed the drawer');
    assert.equal(document.activeElement === origin, true, 'focus returned to the originating message');
    assert.equal(document.activeElement === document.body, false, 'focus did not drop to <body>');
});
