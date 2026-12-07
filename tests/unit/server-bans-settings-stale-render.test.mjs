// Usability regression: loadServerBans(serverId) awaited
// PlexiAPI.getBans(serverId) and then painted the bans straight into the single
// shared #bans-list of the reused server-settings moderation tab. A slow
// response for a server the user already navigated away from painted that
// abandoned server's bans into the newly selected server's settings. A
// superseded request (A -> B -> A) had the same problem: the oldest response
// arrived last and won. A same-tab account switch (which clears currentServer)
// could likewise leak the old account's bans into a freshly reset view. Only a
// response for the still-active request, server and account may paint. This
// mirrors the guard already applied to the emoji / invites / sticker settings
// lists.
//
// Scalar/boolean assertions only (rendered ban user ids) -- no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// showElementLoading is a global published by ui/dom-loading.js in the app.
// Stub it here so the loader decoration never touches the shared list node.
globalThis.showElementLoading = () => {};
window.showElementLoading = globalThis.showElementLoading;

const A = 'srv-a';
const B = 'srv-b';

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: A },
};

globalThis.PlexiAPI = window.PlexiAPI = {
    getAuthenticatedMediaUrl: (url) => url,
};

await import('../../src/js/ui/bounded-list.js');
const { loadServerBans } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);
assert.ok(window.BoundedList, 'BoundedList installed by the module import');

// Capture only the ban user ids handed to the windowed renderer, as scalars.
// Stubbing the renderer and dispose keeps the assertions scalar (no DOM
// deep-diff) and isolates them to whether the guard let a response paint.
let renderedBans = [];
window.BoundedList.render = (_el, rows) => {
    renderedBans = rows.map((b) => String(b.user_id));
};
window.BoundedList.dispose = () => {};

function reset() {
    renderedBans = [];
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: A };
    document.body.innerHTML = '<div id="bans-list"></div>';
}

/** One controllable promise per getBans call, in call order. */
function installApi() {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getBans: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            calls.push({ sid: String(sid), resolve });
            return promise;
        },
    };
    return calls;
}

/** Scalar snapshot of the ban user ids currently painted in the shared list. */
const ban = (userId) => ({
    user_id: userId,
    user: { username: userId },
    reason: '',
});
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a valid ban load still renders into the shared settings list', async () => {
    reset();
    installApi();
    globalThis.PlexiAPI.getBans = () => Promise.resolve([ban('user-a')]);

    await loadServerBans(A);
    await flush();

    assert.deepEqual(renderedBans, ['user-a'], 'the current server renders normally');
});

test('a superseded ban request must not win an A->B->A switch', async () => {
    reset();
    const calls = installApi();

    const first = loadServerBans(A);   // A, pending (oldest)
    await flush();
    AppState.currentServer = { id: B };
    const second = loadServerBans(B);  // B, pending (newest)
    await flush();
    assert.equal(calls.length, 2);
    calls[1].resolve([ban('user-b')]);
    await second;
    await flush();
    assert.deepEqual(renderedBans, ['user-b'], 'the current server renders normally');

    AppState.currentServer = { id: A };   // back to A -- no new request
    calls[0].resolve([ban('user-a')]);
    await first;
    await flush();

    assert.equal(renderedBans.includes('user-a'), false,
        'the oldest request is stale even though the server id matches again');
    assert.deepEqual(renderedBans, ['user-b'],
        'the stale response must not clear or overwrite the current list');
});

test('a ban fetch that lands after the server was switched away must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerBans(A); // A, pending
    await flush();
    assert.equal(calls.length, 1, 'bans for A were requested');
    AppState.currentServer = { id: B };   // switch with no new request
    calls[0].resolve([ban('user-a')]);
    await pending;
    await flush();

    assert.equal(renderedBans.includes('user-a'), false,
        'the abandoned server bans must not paint into the shared settings list');
});

test('a ban fetch landing after an account switch must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerBans(A); // account A, pending
    await flush();
    assert.equal(calls.length, 1);
    AppState.currentUser = { id: 'user-b' }; // same-tab account switch
    AppState.currentServer = null;
    calls[0].resolve([ban('user-a')]);
    await pending;
    await flush();

    assert.equal(renderedBans.includes('user-a'), false,
        'account A bans must not leak into account B');
});
