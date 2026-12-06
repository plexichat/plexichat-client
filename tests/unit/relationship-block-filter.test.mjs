// A RELATIONSHIP_ADD frame is server-controlled. A compromised gateway (or a
// buggy relay) can emit a `pending_incoming` friend request for an id the user
// has BLOCKED. The client already carries the block list in its local roster
// and uses it to filter blocked ids out of the DM sidebar, but the relationship
// handler used to trust the server's status flag and render the request anyway
// (relationship row, toast and friend-request notification). The block list is
// the user's privacy boundary, so it wins over the frame: drop blocked actors
// before any of those render paths run.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

function freshState(relationships) {
    const state = {
        relationships,
        currentUser: { id: 'me', username: 'me' },
        dmChannels: [],
        currentServer: null,
        currentChannel: null,
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

const calls = { cached: 0, rendered: 0, toasts: [], friendRequests: [] };
globalThis.cacheRelationships = () => { calls.cached += 1; };
globalThis.renderFriendsList = () => { calls.rendered += 1; };
window.renderFriendsList = globalThis.renderFriendsList;
globalThis.showToast = (msg) => { calls.toasts.push(msg); };
window.showToast = globalThis.showToast;
globalThis.escapeCssSelector = (value) => String(value).replace(/"/g, '\\"');

const events = await import('../../src/js/friends/events/index.js');
const { handleGatewayDispatch } = await import('../../src/js/websocket-dispatch.js');

const notificationManager = {
    onFriendRequest: (data) => { calls.friendRequests.push(data); },
};
globalThis.NotificationManager = notificationManager;
window.NotificationManager = notificationManager;

// websocket-dispatch.js resolves the legacy handler through the window global.
globalThis.handleRelationshipAdd = events.handleRelationshipAdd;
window.handleRelationshipAdd = events.handleRelationshipAdd;

function reset() {
    calls.cached = 0;
    calls.rendered = 0;
    calls.toasts = [];
    calls.friendRequests = [];
}

function dispatch(data) {
    handleGatewayDispatch({ sessionId: null }, 'RELATIONSHIP_ADD', data);
}

test('a friend request from a blocked id is dropped before any render path', () => {
    const state = freshState([
        { user_id: '7', status: 'blocked', username: 'blocked7' },
        { user_id: '9', status: 'friend', username: 'friend9' },
    ]);
    reset();

    dispatch({ user_id: '7', status: 'pending_incoming', username: 'blocked7' });

    assert.ok(
        !state.relationships.some(r => String(r.user_id) === '7' && r.status === 'pending_incoming'),
        `blocked id must not gain a friend-request row, got ${JSON.stringify(state.relationships)}`,
    );
    assert.equal(calls.cached, 0, 'no cache write for a filtered event');
    assert.equal(calls.rendered, 0, 'no sidebar render for a filtered event');
    assert.equal(calls.toasts.length, 0, 'no friend-request toast for a blocked actor');
    assert.equal(calls.friendRequests.length, 0, 'no friend-request notification for a blocked actor');
});

test('a friend request from a non-blocked id is still rendered (no over-filtering)', () => {
    const state = freshState([{ user_id: '7', status: 'blocked', username: 'blocked7' }]);
    reset();

    dispatch({ user_id: '9', status: 'pending_incoming', username: 'friend9' });

    assert.ok(
        state.relationships.some(r => String(r.user_id) === '9' && r.status === 'pending_incoming'),
        'an unblocked requester must still be added',
    );
    assert.equal(calls.rendered, 1, 'the sidebar still refreshes for a real request');
    assert.equal(calls.friendRequests.length, 1, 'the notification is still raised');
    assert.ok(calls.toasts.some(t => t.includes('friend9')), 'the toast still names the requester');
});

test('the block record itself is still applied, and future requests from that id are filtered', () => {
    const state = freshState([]);
    reset();

    dispatch({ user_id: '9', status: 'friend', username: 'friend9' });
    assert.equal(state.relationships.length, 1, 'a normal add still lands');

    // The user blocks 9; that event must not be swallowed by the new guard.
    dispatch({ user_id: '9', status: 'blocked', username: 'friend9' });
    assert.ok(
        state.relationships.some(r => String(r.user_id) === '9' && r.status === 'blocked'),
        'the blocking action itself must survive',
    );

    reset();
    dispatch({ user_id: 9, status: 'pending_incoming', username: 'friend9' });
    assert.ok(
        !state.relationships.some(r => String(r.user_id) === '9' && r.status === 'pending_incoming'),
        'numeric ids must be blocked too (String() comparison)',
    );
    assert.equal(calls.friendRequests.length, 0, 'no notification after the block');
});

test('isBlockedUserId fails closed on malformed input', () => {
    freshState([{ user_id: '7', status: 'blocked' }]);
    assert.equal(events.isBlockedUserId('7'), true);
    assert.equal(events.isBlockedUserId(7), true);
    assert.equal(events.isBlockedUserId('9'), false);
    assert.equal(events.isBlockedUserId(undefined), false);
});
