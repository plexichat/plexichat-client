// Regression: a request row can go stale before it is clicked -- the request
// was already accepted, declined or cancelled from another tab/device, or the
// gateway event that would have removed the row was missed. Accept/Decline/
// Cancel used to surface only the raw failure and leave the row mounted, so
// every retry failed the same way with no way out. A 404 now means "stale":
// explain it and reload the roster so the server's truth replaces the row.
// Any other failure must stay retryable and must not trigger a reload.
// Scalar / boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const toasts = [];
win.showToast = (message, type) => toasts.push({ message: String(message), type });
globalThis.showToast = win.showToast;

const state = { currentUser: { id: 'user-a' }, relationships: [], dmChannels: [] };
globalThis.AppState = state;
win.AppState = state;

const {
    acceptFriendRequest,
    declineFriendRequest,
    cancelFriendRequest,
} = await import('../../src/js/friends/actions/requests.js');

// Installed by friends/index.js at import time; replace the bridge so the
// post-recovery refresh is observable instead of touching the real sidebar.
let reloads = 0;
win.loadRelationships = async () => { reloads += 1; };
win.renderFriendsList = () => {};

function setApi({ accept, remove } = {}) {
    globalThis.PlexiAPI = {
        acceptFriendRequest: accept || (async () => ({})),
        removeRelationship: remove || (async () => ({})),
        getDMChannels: async () => [],
    };
    win.PlexiAPI = globalThis.PlexiAPI;
}

function reset() {
    toasts.length = 0;
    reloads = 0;
    state.currentUser = { id: 'user-a' };
}

const settle = () => new Promise((r) => setImmediate(r));
const stale = async () => ({ error: { code: 404, message: 'Friend request not found' } });

test('accepting a stale request explains it and reloads the roster', async () => {
    reset();
    setApi({ accept: stale });

    const result = await acceptFriendRequest('u9');
    await settle();

    assert.equal(result, null, 'the stale accept reports that it did nothing');
    assert.equal(
        toasts.some((t) => t.type === 'error' && /Failed to accept/.test(t.message)),
        false,
        'a stale request is not reported as an unqualified failure',
    );
    assert.equal(
        toasts.some((t) => /no longer available/.test(t.message)),
        true,
        'the stale row is explained to the user',
    );
    assert.equal(reloads, 1, 'the roster is reloaded so the stale row cannot be retried forever');
});

test('declining a stale request explains it and reloads the roster', async () => {
    reset();
    setApi({ remove: stale });

    const result = await declineFriendRequest('u9');
    await settle();

    assert.equal(result, null);
    assert.equal(
        toasts.some((t) => /no longer available/.test(t.message)),
        true,
        'the stale row is explained to the user',
    );
    assert.equal(reloads, 1, 'the roster is reloaded');
});

test('cancelling a stale request explains it and reloads the roster', async () => {
    reset();
    setApi({ remove: stale });

    const result = await cancelFriendRequest('u9');
    await settle();

    assert.equal(result, null);
    assert.equal(
        toasts.some((t) => /no longer available/.test(t.message)),
        true,
        'the stale row is explained to the user',
    );
    assert.equal(reloads, 1, 'the roster is reloaded');
});

test('a genuine failure stays retryable and does not reload', async () => {
    reset();
    setApi({ accept: async () => ({ error: { code: 500, message: 'server exploded' } }) });

    await acceptFriendRequest('u8');
    await settle();

    assert.equal(
        toasts.some((t) => t.type === 'error' && t.message.includes('server exploded')),
        true,
        'the real failure is surfaced',
    );
    assert.equal(reloads, 0, 'only a stale request triggers the recovery reload');
});
