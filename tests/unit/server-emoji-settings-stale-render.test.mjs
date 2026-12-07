// Usability regression: loadServerEmoji(serverId) awaited
// PlexiAPI.getServerEmojis(serverId) and then painted the packs straight into the
// single shared #server-emoji-list of the reused server-settings modal. A slow
// response for a server the user already navigated away from painted that
// abandoned server's emoji into the newly selected server's settings. A
// superseded request (A -> B -> A) had the same problem: the oldest response
// arrived last and won. A same-tab account switch (which clears currentServer)
// could likewise leak the old account's emoji into a freshly reset view.
// Only a response for the still-active request, server and account may paint.
// This mirrors the guard already applied to the sticker settings list.
//
// Scalar/boolean assertions only (rendered emoji names) -- no happy-dom DOM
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

const { loadServerEmoji } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

function reset() {
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: A };
    document.body.innerHTML = `
        <div id="server-emoji-list"></div>
        <div id="emoji-limit-hint"></div>
    `;
}

/** One controllable promise per getServerEmojis call, in call order. */
function installApi() {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getServerEmojis: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            calls.push({ sid: String(sid), resolve });
            return promise;
        },
    };
    return calls;
}

/** Scalar snapshot of the emoji names currently painted in the shared list. */
function renderedNames() {
    return [...document.querySelectorAll('#server-emoji-list .emoji-name')]
        .map((el) => el.textContent);
}

const emoji = (name) => ({
    id: name,
    name,
    url: `https://cdn.example/${name}.png`,
    uploader_username: 'u',
});
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a valid emoji load still renders into the shared settings list', async () => {
    reset();
    installApi();
    globalThis.PlexiAPI.getServerEmojis = () => Promise.resolve([emoji('emoji-a')]);

    await loadServerEmoji(A);
    await flush();

    assert.deepEqual(renderedNames(), [':emoji-a:'], 'the current server renders normally');
});

test('a superseded emoji request must not win an A->B->A switch', async () => {
    reset();
    const calls = installApi();

    const first = loadServerEmoji(A);   // A, pending (oldest)
    await flush();
    AppState.currentServer = { id: B };
    const second = loadServerEmoji(B);  // B, pending (newest)
    await flush();
    assert.equal(calls.length, 2);
    calls[1].resolve([emoji('emoji-b')]);
    await second;
    await flush();
    assert.deepEqual(renderedNames(), [':emoji-b:'], 'the current server renders normally');

    AppState.currentServer = { id: A };               // back to A -- no new request
    calls[0].resolve([emoji('emoji-a')]);
    await first;
    await flush();

    assert.equal(renderedNames().includes(':emoji-a:'), false,
        'the oldest request is stale even though the server id matches again');
    assert.deepEqual(renderedNames(), [':emoji-b:'],
        'the stale response must not clear or overwrite the current list');
});

test('an emoji fetch that lands after the server was switched away must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerEmoji(A); // A, pending
    await flush();
    assert.equal(calls.length, 1, 'emoji for A were requested');
    AppState.currentServer = { id: B };               // switch with no new request
    calls[0].resolve([emoji('emoji-a')]);
    await pending;
    await flush();

    assert.equal(renderedNames().includes(':emoji-a:'), false,
        'the abandoned server emoji must not paint into the shared settings list');
});

test('an emoji fetch landing after an account switch must not paint', async () => {
    reset();
    const calls = installApi();

    const pending = loadServerEmoji(A); // account A, pending
    await flush();
    assert.equal(calls.length, 1);
    AppState.currentUser = { id: 'user-b' };          // same-tab account switch
    AppState.currentServer = null;
    calls[0].resolve([emoji('emoji-a')]);
    await pending;
    await flush();

    assert.equal(renderedNames().includes(':emoji-a:'), false,
        'account A emoji must not leak into account B');
});
