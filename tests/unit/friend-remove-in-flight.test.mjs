// Regression: Remove Friend (friends context menu and profile modal) calls
// removeFriend(), which issued PlexiAPI.removeRelationship on every accepted
// click. Unlike its siblings blockUser/unblockUser and the friend-request
// actions, it had no in-flight guard, so a rapid double activation (or a slow
// request) sent the same irreversible DELETE twice and re-rendered twice. The
// action now coalesces repeat calls per account + action + user id and
// releases the key in `finally`, so a refused removal can still be retried.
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

// The native confirmation is accepted in every case below; the guard, not the
// dialog, is what must stop the duplicate request.
win.confirm = () => true;
globalThis.confirm = win.confirm;

const state = { currentUser: { id: 'user-a' }, relationships: [], dmChannels: [] };
globalThis.AppState = state;
win.AppState = state;

const { removeFriend } = await import('../../src/js/friends/actions/friendship.js');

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

const settle = () => new Promise((r) => { setTimeout(r, 0); });

test('rapid repeated removeFriend calls issue a single removeRelationship', async () => {
    signInAs('user-a');
    const gate = deferred();
    setRemove(() => gate.promise);

    const first = removeFriend('u9');
    const second = removeFriend('u9');
    const callsAfterDoubleClick = removeCalls.length;

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second remove while one is in flight must not call the API again');
    assert.equal(removeCalls.length, 1, 'only one removeRelationship is issued in total');
});

test('the guard is released after success so a later remove is allowed', async () => {
    signInAs('user-a');
    setRemove(async () => ({}));

    await removeFriend('u9');
    await settle();
    await removeFriend('u9');
    await settle();

    assert.equal(removeCalls.length, 2, 'a fresh click after the first settles goes through');
});

test('a refused remove releases the guard and surfaces the error', async () => {
    signInAs('user-stable');
    setRemove(async () => ({ error: { message: 'permission denied' } }));

    await removeFriend('u8');
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');

    await removeFriend('u8');
    await settle();
    assert.equal(removeCalls.length, 2, 'the guard is released on refusal so the remove can be retried');
});

test('a pending remove guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setRemove(() => gate.promise);

    const pending = removeFriend('u7');
    assert.equal(removeCalls.length, 1, 'user a started a remove');

    signInAs('user-b');
    const other = removeFriend('u7');
    assert.equal(removeCalls.length, 2, 'the new account may remove the same user');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
});

test('a dismissed confirmation does not start a request', async () => {
    signInAs('user-a');
    setRemove(async () => ({}));
    win.confirm = () => false;
    globalThis.confirm = win.confirm;

    await removeFriend('u6');

    assert.equal(removeCalls.length, 0, 'cancel must not remove the friend');
    win.confirm = () => true;
    globalThis.confirm = win.confirm;
});
