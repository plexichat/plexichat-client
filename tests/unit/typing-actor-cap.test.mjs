// Regression: TYPING_START frames carry a caller-supplied user_id. The
// per-channel typing map (AppState.typingUsers[channelId]) used to accept an
// unlimited number of distinct actors, with a fresh 7s setTimeout per insert.
// A hostile or compromised gateway could stream thousands of unique ids for
// the active channel and grow both the map and the live timer set without
// bound. Typing actors must be capped per channel, with the stalest actor
// evicted to make room for a new one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const CHANNEL = 'chan-flood';
// Mirrors MAX_TYPING_USERS_PER_CHANNEL in message-state.js. The assertions
// below use <= so they verify the security property (bounded) without being
// brittle to a future cap change.
const CAP = 100;

function makeState() {
    const state = {
        currentUser: { id: 'me' },
        currentChannel: { id: CHANNEL },
        messages: {},
        unreadCounts: {},
        typingUsers: {},
        dmChannels: [],
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

function typingFrame(userId) {
    return { channel_id: CHANNEL, user_id: userId, username: 'User ' + userId };
}

function countTyping(state, channel) {
    return Object.keys(state.typingUsers[channel] || {}).length;
}

test('flooding TYPING_START with unique remote actors stays bounded per channel', () => {
    const state = makeState();
    const FLOOD = 500;
    for (let i = 0; i < FLOOD; i += 1) {
        MessageState.handleTypingStart(typingFrame('flood-user-' + i));
    }
    const size = countTyping(state, CHANNEL);
    assert.ok(size > 0, 'at least the latest actors are tracked');
    assert.ok(size <= CAP, 'typing actor map must be capped (got ' + size + ')');
    assert.ok(size < FLOOD, 'flood did not grow the map to the number of frames');
    assert.ok(state.typingUsers[CHANNEL]['flood-user-' + (FLOOD - 1)], 'newest actor is present');
    MessageState.clearAllTypingState();
    assert.ok(countTyping(state, CHANNEL) === 0, 'cleanup empties the bucket');
});

test('admitting a new actor past the cap evicts the stalest existing actor', () => {
    const state = makeState();
    for (let i = 0; i < CAP; i += 1) MessageState.handleTypingStart(typingFrame('u' + i));
    assert.ok(state.typingUsers[CHANNEL]['u0'], 'first actor present once the bucket is full');
    MessageState.handleTypingStart(typingFrame('u-new'));
    assert.ok(!state.typingUsers[CHANNEL]['u0'], 'stalest actor evicted to make room');
    assert.ok(state.typingUsers[CHANNEL]['u-new'], 'new actor admitted');
    assert.ok(countTyping(state, CHANNEL) <= CAP, 'size stays bounded after eviction');
    MessageState.clearAllTypingState();
});

test('re-presenting an existing actor never grows or evicts the bucket', () => {
    const state = makeState();
    for (let i = 0; i < CAP; i += 1) MessageState.handleTypingStart(typingFrame('u' + i));
    const before = countTyping(state, CHANNEL);
    assert.ok(before > 0 && before <= CAP);
    for (let i = 0; i < 50; i += 1) MessageState.handleTypingStart(typingFrame('u0'));
    assert.ok(countTyping(state, CHANNEL) === before, 'refreshing an actor must not change the size');
    assert.ok(state.typingUsers[CHANNEL]['u0'], 'refreshed actor still present');
    MessageState.clearAllTypingState();
});

test('unsafe remote actor keys are still rejected (existing checks not weakened)', () => {
    const state = makeState();
    ['__proto__', 'constructor', 'prototype'].forEach((key) => {
        MessageState.handleTypingStart(typingFrame(key));
    });
    assert.ok(countTyping(state, CHANNEL) === 0, 'special object keys must not be stored');
    MessageState.handleTypingStart(typingFrame('ok-user'));
    assert.ok(countTyping(state, CHANNEL) === 1, 'a normal actor is still accepted');
    MessageState.clearAllTypingState();
});
