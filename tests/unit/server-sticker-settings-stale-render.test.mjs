// Usability regression: loadServerStickersForSettings(serverId) awaited
// PlexiAPI.getServerStickers(serverId) and then painted the packs straight into
// the single shared #server-sticker-list of the reused server-settings modal.
// A slow response for a server the user already navigated away from painted
// that abandoned server's stickers into the newly selected server's settings.
// A superseded request (A -> B -> A) had the same problem: the oldest response
// arrived last and won. A same-tab account switch (which clears currentServer)
// could likewise leak the old account's stickers into a freshly reset view.
// Only a response for the still-active request, server and account may paint.
// The generation token is a module-local request number (not cached user data),
// so it stays clean across same-tab account switches, and no user-facing string
// is added (i18n unaffected).
//
// Scalar/boolean assertions only (rendered sticker names) -- no happy-dom DOM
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

const { loadServerStickersForSettings } = await import(
    '../../src/js/modules/servers/parts/server-extras.js'
);

function reset() {
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: A };
    document.body.innerHTML = `
        <div id="server-sticker-list"></div>
        <div id="sticker-limit-hint"></div>
    `;
}

/** One controllable promise per getServerStickers call, in call order. */
function installApi() {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getServerStickers: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            calls.push({ sid: String(sid), resolve });
            return promise;
        },
    };
    return calls;
}

/** Scalar snapshot of the sticker names currently painted in the shared list. */
function renderedNames() {
    return [...document.querySelectorAll('#server-sticker-list .emoji-name')]
        .map((el) => el.textContent);
}

const pack = (name) => ({
    pack_type: 'server',
    stickers: [{ id: name, name, url: `https://cdn.example/${name}.png` }],
});
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a valid sticker load still renders into the shared settings list', async () => {
    reset();
    installApi();
    globalThis.PlexiAPI.getServerStickers = () => Promise.resolve([pack('sticker-a')]);

    await loadServerStickersForSettings(A);
    await flush();

    assert.deepEqual(renderedNames(), ['sticker-a'], 'the current server renders normally');
});

test('a superseded sticker request must not win an A->B->A switch', async () => {
    reset();
    const calls = installApi();

    const first = loadServerStickersForSettings(A);   // A, pending (oldest)
    await flush();
    AppState.currentServer = { id: B };
    const second = loadServerStickersForSettings(B);  // B, pending (newest)
    await flush();
    assert.equal(calls.length, 2);
    calls[1].resolve([pack('sticker-b')]);
    await second;
    await flush();
    assert.deepEqual(renderedNames(), ['sticker-b'], 'the current server renders normally');

    AppState.currentServer = { id: A };               // back to A -- no new request
    calls[0].resolve([pack('sticker-a')]);
    await first;
    await flush();

    assert.equal(renderedNames().includes('sticker-a'), false,
        'the oldest request is stale even though the server id matches again');
    assert.deepEqual(renderedNames(), ['sticker-b'],
        'the stale response must not clear or overwrite the current list');
});

test('a sticker fetch that lands after the server was switched away must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerStickersForSettings(A); // A, pending
    await flush();
    assert.equal(calls.length, 1, 'stickers for A were requested');
    AppState.currentServer = { id: B };               // switch with no new request
    calls[0].resolve([pack('sticker-a')]);
    await pending;
    await flush();

    assert.equal(renderedNames().includes('sticker-a'), false,
        'the abandoned server stickers must not paint into the shared settings list');
});

test('a sticker fetch landing after an account switch must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerStickersForSettings(A); // account A, pending
    await flush();
    assert.equal(calls.length, 1);
    AppState.currentUser = { id: 'user-b' };          // same-tab account switch
    AppState.currentServer = null;
    calls[0].resolve([pack('sticker-a')]);
    await pending;
    await flush();

    assert.equal(renderedNames().includes('sticker-a'), false,
        'account A stickers must not leak into account B');
});
