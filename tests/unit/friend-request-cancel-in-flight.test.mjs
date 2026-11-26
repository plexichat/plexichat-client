// Regression: the Cancel Request control (outgoing-request sidebar row and
// profile modal) calls cancelFriendRequest(), which issued
// PlexiAPI.removeRelationship on every click with no in-flight guard. A rapid
// double-click therefore sent the same cancellation twice and re-rendered
// twice. The action coalesces repeat calls per account + action + user id and
// releases the key in `finally`, so a refused cancellation can be retried.
// Scalar / boolean assertions against a deferred gate only -- no happy-dom
// DOM deep-diff.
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

const { cancelFriendRequest } = await import('../../src/js/friends/actions/requests.js');

// These are installed by friends/index.js at import time; replace the bridge
// so the post-success refresh is a no-op in these isolated cases.
win.loadRelationships = async () => {};
win.renderFriendsList = () => {};

let removeCalls = [];
function setRemove(impl) {
    removeCalls = [];
    globalThis.PlexiAPI = {
        removeRelationship: (...args) => { removeCalls.push(args); return impl(...args); },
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

test('rapid repeated cancelFriendRequest calls issue a single removeRelationship', async () => {
    signInAs('user-a');
    const gate = deferred();
    setRemove(() => gate.promise);

    const first = cancelFriendRequest('u9');
    const second = cancelFriendRequest('u9');
    const callsAfterDoubleClick = removeCalls.length;

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second cancel while one is in flight must not call the API again');
    assert.equal(removeCalls.length, 1, 'only one removeRelationship is issued in total');
});

test('the guard is released after success so a later cancellation is allowed', async () => {
    signInAs('user-a');
    setRemove(async () => ({}));

    await cancelFriendRequest('u9');
    await settle();
    await cancelFriendRequest('u9');
    await settle();

    assert.equal(removeCalls.length, 2, 'a fresh click after the first settles goes through');
});

test('a refused cancellation releases the guard and surfaces the error', async () => {
    signInAs('user-stable');
    setRemove(async () => ({ error: { message: 'permission denied' } }));

    await cancelFriendRequest('u8');
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');

    await cancelFriendRequest('u8');
    await settle();
    assert.equal(removeCalls.length, 2, 'the guard is released on refusal so the cancellation can be retried');
});

test('a pending cancel guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setRemove(() => gate.promise);

    const pending = cancelFriendRequest('u7');
    assert.equal(removeCalls.length, 1, 'user a started a cancellation');

    signInAs('user-b');
    const other = cancelFriendRequest('u7');
    assert.equal(removeCalls.length, 2, 'the new account may cancel for the same user');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
});
