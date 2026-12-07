// Regression: the Add Friend form (and the other callers of
// window.sendFriendRequest) invoked sendFriendRequest(), which issued
// PlexiAPI.sendFriendRequest on every click with no in-flight guard. The form
// modal only closes after the awaited call, so a rapid double-click sent the
// same POST twice. The action now coalesces repeat calls per account +
// identifier and releases the key in `finally`, so a refused send can still be
// retried. Scalar / boolean assertions against a deferred gate only -- no
// happy-dom DOM deep-diff.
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

const { sendFriendRequest } = await import('../../src/js/friends/actions/requests.js');

// loadFriendsList() (from friends/index.js) runs after a successful send; stub
// its two window bridges so the post-success refresh is a no-op in these cases.
win.loadRelationships = async () => {};
win.renderFriendsList = () => {};

let sendCalls = [];
function setSend(impl) {
    sendCalls = [];
    globalThis.PlexiAPI = {
        sendFriendRequest: (...args) => { sendCalls.push(args); return impl(...args); },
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

test('rapid repeated sendFriendRequest calls issue a single API request', async () => {
    signInAs('user-a');
    const gate = deferred();
    setSend(() => gate.promise);

    const first = sendFriendRequest('9');
    const second = sendFriendRequest('9');
    const callsAfterDoubleClick = sendCalls.length;

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second send while one is in flight must not call the API again');
    assert.equal(sendCalls.length, 1, 'only one sendFriendRequest is issued in total');
});

test('the guard is released after success so a later send is allowed', async () => {
    signInAs('user-a');
    setSend(async () => ({}));

    await sendFriendRequest('9');
    await settle();
    await sendFriendRequest('9');
    await settle();

    assert.equal(sendCalls.length, 2, 'a fresh click after the first settles goes through');
});

test('a refused send releases the guard and surfaces the error', async () => {
    signInAs('user-stable');
    setSend(async () => ({ error: { message: 'rate limited' } }));

    await sendFriendRequest('8');
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('rate limited')), true, 'failure is surfaced');

    await sendFriendRequest('8');
    await settle();
    assert.equal(sendCalls.length, 2, 'the guard is released on refusal so the send can be retried');
});

test('a pending send guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setSend(() => gate.promise);

    const pending = sendFriendRequest('7');
    assert.equal(sendCalls.length, 1, 'user a started a send');

    signInAs('user-b');
    const other = sendFriendRequest('7');
    assert.equal(sendCalls.length, 2, 'the new account may send to the same user');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
});
