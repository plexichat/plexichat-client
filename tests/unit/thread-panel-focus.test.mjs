// Usability regression: the thread pane and reply drawer are overlays. They
// used to open without moving focus (a keyboard user stayed on the row behind
// the panel) and close by dropping the `open` class, which left focus on a
// control that was now hidden. Both now remember the opener, put focus in the
// drawer's reply composer on open, and hand focus back on close. After sending
// a reply the composer is refocused too, so a user who clicked Send does not
// have to click back into the empty field to write another reply.
//
// Boolean/scalar assertions only: no happy-dom node deep-diff (see
// scripts/run-node-test.mjs for why).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-focus' },
    currentUser: { id: 'user-focus' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    listChannelThreads: async () => [{ id: 't-focus', name: 'Focus thread', message_count: 1, state: 'active' }],
    getThread: async () => ({ name: 'Focus thread' }),
    getThreadMessages: async () => ({ messages: [{ author_username: 'alice', content: 'hi', created_at: 1718452800000 }] }),
    sendThreadMessage: async () => ({ id: 'm-1' }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { openThread, showThreadsPane } = await import('../../src/js/features/thread.js');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function addOpener(label) {
    const opener = document.createElement('button');
    opener.textContent = label;
    document.body.appendChild(opener);
    opener.focus();
    return opener;
}

test('opening the drawer focuses the reply composer', async () => {
    const opener = addOpener('Open thread');
    await openThread('t-focus');

    const drawer = document.getElementById('thread-drawer');
    assert.ok(drawer, 'thread drawer rendered');
    assert.equal(drawer.classList.contains('open'), true, 'drawer is open');
    const input = drawer.querySelector('#thread-input');
    assert.ok(input, 'reply composer present');
    assert.ok(document.activeElement === input, 'focus moved into the composer on open');
    assert.ok(opener !== document.activeElement, 'focus is no longer on the opener behind the panel');
});

test('closing the drawer restores focus to the opener (x and back)', async () => {
    // The previous test left the reused drawer open. Close it first so this
    // open is a genuine new open and captures this test's opener.
    if (document.getElementById('thread-drawer')?.classList.contains('open')) {
        document.getElementById('thread-close-btn').click();
    }
    const opener = addOpener('Open again');
    await openThread('t-focus');
    const drawer = document.getElementById('thread-drawer');

    document.getElementById('thread-close-btn').click();
    assert.equal(drawer.classList.contains('open'), false, 'x closes the drawer');
    assert.ok(document.activeElement === opener, 'x restores focus to the opener');

    // Reopen from the same opener, then use the back button.
    opener.focus();
    await openThread('t-focus');
    assert.ok(document.activeElement === drawer.querySelector('#thread-input'), 'reopen focuses the composer again');
    document.getElementById('thread-back-btn').click();
    assert.equal(drawer.classList.contains('open'), false, 'back closes the drawer');
    assert.ok(document.activeElement === opener, 'back restores focus to the opener');
});

test('sending a reply refocuses the composer instead of leaving focus on Send', async () => {
    await openThread('t-focus');
    const drawer = document.getElementById('thread-drawer');
    const form = drawer.querySelector('#thread-form');
    const input = drawer.querySelector('#thread-input');
    const send = form.querySelector('button[type="submit"]');

    input.value = 'hello';
    send.focus();
    assert.ok(document.activeElement === send, 'precondition: Send holds focus after a click');
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();

    assert.equal(input.value, '', 'reply draft was sent');
    assert.equal(send.disabled, false, 'Send is re-enabled');
    assert.ok(document.activeElement === input, 'focus returns to the now-empty composer');
});

test('closing the threads pane restores focus to its opener', async () => {
    const opener = addOpener('Show threads');
    await showThreadsPane();
    const pane = document.getElementById('threads-pane');
    assert.ok(pane, 'threads pane rendered');
    assert.equal(pane.classList.contains('open'), true, 'pane is open');

    document.getElementById('threads-close-btn').click();
    assert.equal(pane.classList.contains('open'), false, 'pane closes');
    assert.ok(document.activeElement === opener, 'pane close restores focus to its opener');

    // The pane element and listener are reused: a second open must capture the
    // new opener rather than the one from the first cycle.
    const second = addOpener('Show threads again');
    await showThreadsPane();
    document.getElementById('threads-close-btn').click();
    assert.ok(document.activeElement === second, 'reopen captures the new opener');
});
