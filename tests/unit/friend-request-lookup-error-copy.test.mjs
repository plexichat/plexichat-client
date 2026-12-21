// Regression: sendFriendRequest() resolves a username through
// PlexiAPI.searchUserByUsername() and used to collapse every lookup failure
// that was not a 404 into "User not found.". A transport failure (code 0:
// offline, timeout, CORS) or a 5xx therefore blamed the typed name for a
// request that never completed, sending the user off to edit a valid
// username with no hint that the server was unreachable.
//
// Scalar / boolean assertions against stubbed globals only -- no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const toasts = [];
win.showToast = (message, type) => toasts.push({ message: String(message), type });
globalThis.showToast = win.showToast;

const state = { currentUser: { id: 'user-a' }, relationships: [], dmChannels: [] };
globalThis.AppState = state;
win.AppState = state;

const { sendFriendRequest } = await import('../../src/js/friends/actions/requests.js');

let sendCalls = [];
function setLookup(impl) {
    sendCalls = [];
    globalThis.PlexiAPI = {
        searchUserByUsername: (...args) => impl(...args),
        sendFriendRequest: (...args) => {
            sendCalls.push(args);
            return Promise.resolve({});
        },
    };
    win.PlexiAPI = globalThis.PlexiAPI;
}

function lastToast() {
    return toasts[toasts.length - 1] || { message: '', type: '' };
}

test('a transport failure while resolving a username does not claim the user is missing', async () => {
    toasts.length = 0;
    setLookup(async () => ({ error: { code: 0, message: 'Failed to fetch' } }));

    const result = await sendFriendRequest('valid-name');

    assert.equal(result, null, 'the send is abandoned');
    assert.equal(sendCalls.length, 0, 'no friend request is posted after a failed lookup');
    const toast = lastToast();
    assert.equal(toast.type, 'error');
    assert.doesNotMatch(toast.message, /user not found|no user found/i,
        'a transport failure must not blame the username');
    assert.match(toast.message, /server|connection/i,
        'the copy names the unreachable server and the connection to check');
    assert.match(toast.message, /try again/i, 'the copy offers a next step');
});

test('a server error while resolving a username is not reported as a missing user', async () => {
    toasts.length = 0;
    setLookup(async () => ({ error: { code: 500, message: 'Internal Server Error' } }));

    const result = await sendFriendRequest('valid-name');

    assert.equal(result, null);
    assert.equal(sendCalls.length, 0);
    const toast = lastToast();
    assert.doesNotMatch(toast.message, /user not found|no user found/i);
    assert.match(toast.message, /try again/i, 'the copy offers a next step');
});

test('an explicit 404 keeps the specific not-found copy', async () => {
    toasts.length = 0;
    setLookup(async () => ({ error: { code: 404, message: 'Not Found' } }));

    await sendFriendRequest('ghost');

    const toast = lastToast();
    assert.equal(toast.type, 'error');
    assert.match(toast.message, /No user found with username "ghost"\./);
    assert.equal(sendCalls.length, 0);
});

test('a lookup that returns no user and no error keeps the plain fallback', async () => {
    toasts.length = 0;
    setLookup(async () => ({}));

    await sendFriendRequest('ghost');

    assert.equal(lastToast().message, 'User not found.');
    assert.equal(sendCalls.length, 0);
});

test('a resolved username is still sent to the API', async () => {
    toasts.length = 0;
    setLookup(async () => ({ id: '42', username: 'real-user' }));
    win.loadRelationships = async () => {};
    win.renderFriendsList = () => {};

    const result = await sendFriendRequest('real-user');

    assert.equal(result, true);
    assert.equal(sendCalls.length, 1, 'the resolved id is used for the request');
    assert.equal(sendCalls[0][0], '42');
});
