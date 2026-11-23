// Usability regression: loadChannels(serverId) awaited getCachedChannels() and
// then PlexiAPI.getServerChannels(), and painted into the single shared
// #channel-list after each await with no check that the server was still the
// active one. A late response for a server the user already left painted that
// abandoned server's channel list over the newly selected one, and an A -> B
// -> A switch let the oldest response win. A same-tab account switch (which
// clears currentServer) could likewise leak the old account's channel ids back
// into a freshly reset view. Only a response that is still the newest request
// AND still belongs to the active context may paint. The generation token is a
// module-local request number (not cached user data), so it stays clean across
// accounts, and no user-facing string is added (i18n unaffected).
//
// Scalar/boolean assertions only (rendered channel ids) -- no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;

const A = 'srv-a';
const B = 'srv-b';

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: A },
    currentChannel: null,
    channels: {},
    unreadCounts: {},
    servers: [],
    relationships: [],
};
globalThis.WebSocketManager = window.WebSocketManager = {
    isConnected: () => false,
    send: () => {},
};
globalThis.WS_OPCODES = window.WS_OPCODES = {};
globalThis.showToast = window.showToast = () => {};
globalThis.cacheChannels = window.cacheChannels = () => Promise.resolve();

const { loadChannels } = await import('../../src/js/modules/servers/channels.js');
// The module installs a real window.selectChannel at import time; replace it
// with a no-op afterwards so auto-select cannot drag unrelated API calls in.
window.selectChannel = () => {};

/** One controllable promise per getServerChannels call, in call order. */
function installApi() {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getServerChannels: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            calls.push({ sid: String(sid), resolve });
            return promise;
        },
    };
    // No cached channels: the only paint is the fresh-response one.
    globalThis.getCachedChannels = window.getCachedChannels = () => Promise.resolve([]);
    return calls;
}

function reset() {
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: A };
    AppState.currentChannel = null;
    AppState.channels = {};
    AppState.unreadCounts = {};
    document.body.innerHTML = '<div id="channel-list"></div>';
}

/** Scalar snapshot of the ids currently painted in the shared channel list. */
function renderedIds() {
    const list = document.getElementById('channel-list');
    return [...list.querySelectorAll('.channel-item')].map((el) => el.dataset.channelId);
}

const channel = (id) => ({ id, name: id, channel_type: 'text' });
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a channel fetch that lands after the server was switched away must not paint', async () => {
    reset();
    const calls = installApi();

    const loadA = loadChannels(A);
    await flush(); // reach the getServerChannels await
    assert.equal(calls.length, 1, 'channels for A were requested');

    AppState.currentServer = { id: B }; // user switches to B while A is in flight
    calls[0].resolve([channel('chan-a')]);
    await loadA;

    assert.equal(renderedIds().includes('chan-a'), false,
        'the abandoned server channel list must not paint into the shared sidebar');
});

test('a superseded channel request for the same server must not win an A->B->A switch', async () => {
    reset();
    const calls = installApi();

    const first = loadChannels(A);        // A, pending (oldest)
    await flush();
    AppState.currentServer = { id: B };
    const second = loadChannels(B);       // B, pending (newest)
    await flush();
    assert.equal(calls.length, 2);
    calls[1].resolve([channel('chan-b')]);
    await second;

    assert.deepEqual(renderedIds(), ['chan-b'], 'the current server renders normally');

    AppState.currentServer = { id: A };   // back to A -- no new getServerChannels call
    calls[0].resolve([channel('chan-a')]);
    await first;

    assert.equal(renderedIds().includes('chan-a'), false,
        'the oldest request is stale even though the server id matches again');
    assert.deepEqual(renderedIds(), ['chan-b'],
        'the stale response must not clear or overwrite the current list');
});

test('a channel response landing after an account switch must not paint', async () => {
    reset();
    const calls = installApi();

    const loadA = loadChannels(A);
    await flush();
    assert.equal(calls.length, 1);

    // Same-tab account switch: new user, old account's server context cleared.
    AppState.currentUser = { id: 'user-b' };
    AppState.currentServer = null;
    AppState.channels = {};
    calls[0].resolve([channel('chan-a')]);
    await loadA;

    assert.equal(renderedIds().includes('chan-a'), false,
        'account A channel ids must not leak into account B');
});

test('a cached channel paint that lands after a server switch must not paint', async () => {
    reset();
    const fresh = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getServerChannels: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            fresh.push({ sid: String(sid), resolve });
            return promise;
        },
    };
    const cached = [];
    globalThis.getCachedChannels = window.getCachedChannels = (sid) => {
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        cached.push({ sid: String(sid), resolve });
        return promise;
    };

    const loadA = loadChannels(A);
    await flush(); // now awaiting the cached lookup
    assert.equal(cached.length, 1);

    AppState.currentServer = { id: B };
    cached[0].resolve([channel('chan-a-cached')]);
    await flush(); // let the cached continuation run
    assert.equal(renderedIds().includes('chan-a-cached'), false,
        'a stale cached paint must not overwrite the new server context');
    // The fixed path aborts before requesting fresh channels; the broken
    // path keeps going. Resolve any fresh request so the promise settles.
    if (fresh.length) fresh[0].resolve([]);
    await loadA;
});
