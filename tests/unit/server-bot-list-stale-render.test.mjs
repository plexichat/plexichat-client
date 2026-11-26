// Usability regression: loadServerBots(serverId) awaited
// PlexiAPI.getApprovedBots(serverId) and then painted the result straight into
// the single shared #server-bots-list of the reused server-settings modal. A
// slow response for a server the user already navigated away from painted that
// abandoned server's bots into the newly selected server's settings. A
// superseded request (A -> B -> A) had the same problem: the oldest response
// arrived last and won. A same-tab account switch could likewise leak the old
// account's bots into a freshly reset view. Only a response for the still-active
// request, server and account may paint. The generation token is a module-local
// request number (not cached user data), so it stays clean across same-tab
// account switches, and no user-facing string is added (i18n unaffected).
//
// Scalar/boolean assertions only (rendered bot application ids) -- no happy-dom
// DOM deep-diff.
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

globalThis.confirm = () => false;
window.showToast = () => {};
globalThis.PlexiAPI = window.PlexiAPI = {};

// bounded-list.js publishes the keyed renderer the bot list paints through.
await import('../../src/js/ui/bounded-list.js');
const { loadServerBots } = await import(
    '../../src/js/modules/servers/parts/server-extras.js'
);

// Capture only the bot ids handed to the shared list renderer. Stubbing the
// renderer keeps the assertions scalar and avoids any DOM deep-diff.
const renders = [];
window.BoundedList.render = (_el, rows) => {
    renders.push(rows.map((bot) => String(bot.application_id)));
};
window.BoundedList.dispose = () => {};

function reset() {
    renders.length = 0;
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: A };
    document.body.innerHTML = `
        <div id="server-bots-list"></div>
    `;
}

/** One controllable promise per getApprovedBots call, in call order. */
function installApi() {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getApprovedBots: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            calls.push({ sid: String(sid), resolve });
            return promise;
        },
        getBotRequests: async () => [],
        getBotDirectory: async () => ({ bots: [] }),
    };
    return calls;
}

const bot = (id) => ({ application_id: id, app_name: `Bot ${id}`, status: 'active' });
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a valid bot load still renders into the shared settings list', async () => {
    reset();
    installApi();
    globalThis.PlexiAPI.getApprovedBots = async () => [bot('app-a')];

    await loadServerBots(A);
    await flush();

    assert.deepEqual(renders, [['app-a']], 'the current server renders normally');
});

test('a superseded bot request must not win an A->B->A switch', async () => {
    reset();
    const calls = installApi();

    const first = loadServerBots(A);   // A, pending (oldest)
    await flush();
    AppState.currentServer = { id: B };
    const second = loadServerBots(B);  // B, pending (newest)
    await flush();
    assert.equal(calls.length, 2);
    calls[1].resolve([bot('app-b')]);
    await second;
    await flush();
    assert.deepEqual(renders, [['app-b']], 'the current server renders normally');

    AppState.currentServer = { id: A }; // back to A -- no new request
    calls[0].resolve([bot('app-a')]);
    await first;
    await flush();

    assert.equal(renders.some((ids) => ids.includes('app-a')), false,
        'the oldest request is stale even though the server id matches again');
    assert.deepEqual(renders, [['app-b']],
        'the stale response must not overwrite the current list');
});

test('a bot fetch that lands after the server was switched away must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerBots(A); // A, pending
    await flush();
    assert.equal(calls.length, 1, 'bots for A were requested');
    AppState.currentServer = { id: B }; // switch with no new request
    calls[0].resolve([bot('app-a')]);
    await pending;
    await flush();

    assert.equal(renders.some((ids) => ids.includes('app-a')), false,
        'the abandoned server bots must not paint into the shared settings list');
});

test('a bot fetch landing after an account switch must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerBots(A); // account A, pending
    await flush();
    assert.equal(calls.length, 1);
    AppState.currentUser = { id: 'user-b' }; // same-tab account switch
    AppState.currentServer = null;
    calls[0].resolve([bot('app-a')]);
    await pending;
    await flush();

    assert.equal(renders.some((ids) => ids.includes('app-a')), false,
        'account A bots must not leak into account B');
});
