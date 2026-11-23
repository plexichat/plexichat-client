// Regression: the Decline control (incoming-request row and profile modal)
// calls declineFriendRequest(), which issued PlexiAPI.removeRelationship on
// every click with no in-flight guard. A rapid double-click therefore sent the
// same decline twice and re-rendered twice. The action now coalesces repeat
// calls per account + action + user id and releases the key in `finally`, so a
// refused decline can still be retried. Scalar / boolean assertions against a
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

const { declineFriendRequest } = await import('../../src/js/friends/actions/requests.js');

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

test('rapid repeated declineFriendRequest calls issue a single removeRelationship', async () => {
    signInAs('user-a');
    const gate = deferred();
    setRemove(() => gate.promise);

    const first = declineFriendRequest('u9');
    const second = declineFriendRequest('u9');
    const callsAfterDoubleClick = removeCalls.length;

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second decline while one is in flight must not call the API again');
    assert.equal(removeCalls.length, 1, 'only one removeRelationship is issued in total');
});

test('the guard is released after success so a later decline is allowed', async () => {
    signInAs('user-a');
    setRemove(async () => ({}));

    await declineFriendRequest('u9');
    await settle();
    await declineFriendRequest('u9');
    await settle();

    assert.equal(removeCalls.length, 2, 'a fresh click after the first settles goes through');
});

test('a refused decline releases the guard and surfaces the error', async () => {
    signInAs('user-stable');
    setRemove(async () => ({ error: { message: 'permission denied' } }));

    await declineFriendRequest('u8');
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');

    await declineFriendRequest('u8');
    await settle();
    assert.equal(removeCalls.length, 2, 'the guard is released on refusal so the decline can be retried');
});

test('a pending decline guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setRemove(() => gate.promise);

    const pending = declineFriendRequest('u7');
    assert.equal(removeCalls.length, 1, 'user a started a decline');

    signInAs('user-b');
    const other = declineFriendRequest('u7');
    assert.equal(removeCalls.length, 2, 'the new account may decline the same user');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
});
