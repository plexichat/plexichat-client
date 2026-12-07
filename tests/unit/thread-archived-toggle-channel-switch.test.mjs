// The threads pane is built once and its archived-toggle listener is reused
// across channel switches. That listener closed over the channel id from the
// first open, so after switching channels "Show archived" loaded the previous
// channel's archived list and the return to active repainted the previous
// channel's rows. Resolve the channel at click time and drop a response whose
// channel changed while it was in flight.
//
// Scalar/text assertions only; no happy-dom DOM deep-diff.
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

const ACTIVE = {
    'chan-a': [{ id: 'a-active', name: 'Alpha active', message_count: 1 }],
    'chan-b': [{ id: 'b-active', name: 'Bravo active', message_count: 2 }],
};
const ARCHIVED = {
    'chan-a': [{ id: 'a-archived', name: 'Alpha archived', message_count: 3 }],
    'chan-b': [{ id: 'b-archived', name: 'Bravo archived', message_count: 4 }],
};

const activeCalls = [];
const archivedCalls = [];

globalThis.AppState = {
    currentUser: { id: 'user-channel-switch' },
    currentChannel: { id: 'chan-a' },
    currentServer: { id: 'srv-1' },
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    listChannelThreads: async (channelId) => {
        activeCalls.push(String(channelId));
        return ACTIVE[channelId] || [];
    },
    listArchivedThreads: async (channelId) => {
        archivedCalls.push(String(channelId));
        return ARCHIVED[channelId] || [];
    },
};
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = () => {};

const { showThreadsPane } = await import('../../src/js/features/thread.js');

async function until(predicate, max = 50) {
    for (let i = 0; i < max && !predicate(); i++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
    return predicate();
}

const list = () => document.getElementById('threads-list');
const toggle = () => document.getElementById('threads-archived-toggle');

test('archived toggle acts on the channel currently open, not the one that built the pane', async () => {
    document.body.innerHTML = '<div class="app-container"></div>';

    await showThreadsPane();
    assert.equal(await until(() => activeCalls.length === 1), true, 'first open loaded channel A');
    assert.match(list().textContent, /Alpha active/, 'channel A rows are mounted');

    // Close and reopen after a channel switch. The pane element (and therefore
    // its archived-toggle listener) is reused, exactly as in the app.
    document.getElementById('threads-pane')?.classList.remove('open');
    AppState.currentChannel = { id: 'chan-b' };
    await showThreadsPane();
    assert.equal(await until(() => activeCalls.length === 2), true, 'reopen loaded channel B');
    assert.match(list().textContent, /Bravo active/, 'channel B rows replaced channel A');

    toggle().click();
    assert.equal(await until(() => archivedCalls.length === 1), true, 'archived list requested');
    assert.deepEqual(archivedCalls, ['chan-b'], 'archived request targets the current channel');
    assert.match(list().textContent, /Bravo archived/, 'current channel archived rows are mounted');
    assert.doesNotMatch(list().textContent, /Alpha archived/, 'previous channel rows are not mounted');

    toggle().click();
    assert.match(list().textContent, /Bravo active/, 'return to active restores the current channel');
    assert.doesNotMatch(list().textContent, /Alpha active/, 'return to active never repaints the old channel');
});
