// Regression: the Accept control (incoming-request row and profile modal)
// calls acceptFriendRequest(), which issued PlexiAPI.acceptFriendRequest on
// every click. The sidebar row disabled its own button, but the profile modal
// (and any other caller) could still dispatch the action twice, sending the
// same accept twice and re-rendering twice. The action now coalesces repeat
// calls per account + action + user id and releases the key in `finally`, so a
// refused accept can still be retried. Scalar / boolean assertions against a
// deferred gate only -- no happy-dom DOM deep-diff.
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

const { acceptFriendRequest } = await import('../../src/js/friends/actions/requests.js');

// These are installed by friends/index.js at import time; replace the bridge
// so the post-success refresh is a no-op in these isolated cases.
win.loadRelationships = async () => {};
win.renderFriendsList = () => {};

let acceptCalls = [];
function setAccept(impl) {
    acceptCalls = [];
    globalThis.PlexiAPI = {
        acceptFriendRequest: (...args) => { acceptCalls.push(args); return impl(...args); },
        getDMChannels: async () => [],
    };
    win.PlexiAPI = globalThis.PlexiAPI;
}

function signInAs(userId) {
    state.currentUser = { id: userId };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const settle = () => new Promise((r) => setImmediate(r));

test('rapid repeated acceptFriendRequest calls issue a single accept', async () => {
    signInAs('user-a');
    const gate = deferred();
    setAccept(() => gate.promise);

    const first = acceptFriendRequest('u9');
    const second = acceptFriendRequest('u9');
    const callsAfterDoubleClick = acceptCalls.length;

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second accept while one is in flight must not call the API again');
    assert.equal(acceptCalls.length, 1, 'only one accept is issued in total');
    assert.equal(await second, null, 'the coalesced call reports that it did nothing');
});

test('the guard is released after success so a later accept is allowed', async () => {
    signInAs('user-a');
    setAccept(async () => ({}));

    await acceptFriendRequest('u9');
    await settle();
    await acceptFriendRequest('u9');
    await settle();

    assert.equal(acceptCalls.length, 2, 'a fresh click after the first settles goes through');
});

test('a refused accept releases the guard and surfaces the error', async () => {
    signInAs('user-stable');
    setAccept(async () => ({ error: { message: 'permission denied' } }));

    await acceptFriendRequest('u8');
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');

    await acceptFriendRequest('u8');
    await settle();
    assert.equal(acceptCalls.length, 2, 'the guard is released on refusal so the accept can be retried');
});

test('a pending accept guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setAccept(() => gate.promise);

    const pending = acceptFriendRequest('u7');
    assert.equal(acceptCalls.length, 1, 'user a started an accept');

    signInAs('user-b');
    const other = acceptFriendRequest('u7');
    assert.equal(acceptCalls.length, 2, 'the new account may accept the same user');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
});
