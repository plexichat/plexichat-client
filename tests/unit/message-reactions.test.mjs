// Regression tests for the optimistic reaction removal.
//
// removeReaction removes the reaction locally, then confirms with the server.
// Its {error} branch rolled the removal back, but its `catch` only toasted, so
// a *thrown* call left the reaction gone on screen. (addReaction already rolled
// back on both paths.) Both failures now restore the optimistic removal.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-reactions.js');
const MessageReactions = window.MessageReactions;

const CHANNEL = 'chan-reactions';

function makeState(message) {
    const state = {
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [message] },
    };
    globalThis.AppState = state;
    window.AppState = state;
    window.showToast = () => {};
    return state;
}

test('a thrown remove restores the optimistic removal', async () => {
    const message = { id: 'm1', reactions: [{ emoji: '\u{1F44D}', count: 1, me: true }] };
    makeState(message);
    globalThis.PlexiAPI = {
        removeReaction: async () => { throw new Error('network'); },
    };

    await MessageReactions.removeReaction('m1', '\u{1F44D}');

    assert.equal(message.reactions.length, 1, 'the reaction is back');
    assert.equal(message.reactions[0].emoji, '\u{1F44D}');
    assert.equal(message.reactions[0].count, 1);
    assert.equal(message.reactions[0].me, true);
});

test('a refused remove restores the optimistic removal', async () => {
    const message = { id: 'm2', reactions: [{ emoji: '\u{1F44D}', count: 2, me: true }] };
    makeState(message);
    globalThis.PlexiAPI = {
        removeReaction: async () => ({ error: { message: 'no' } }),
    };

    await MessageReactions.removeReaction('m2', '\u{1F44D}');

    assert.equal(message.reactions[0].count, 2, 'the other count is restored');
    assert.equal(message.reactions[0].me, true);
});

test('a successful remove keeps the optimistic removal', async () => {
    const message = { id: 'm3', reactions: [{ emoji: '\u{1F44D}', count: 2, me: true }] };
    makeState(message);
    globalThis.PlexiAPI = { removeReaction: async () => ({}) };

    await MessageReactions.removeReaction('m3', '\u{1F44D}');

    assert.equal(message.reactions.length, 1);
    assert.equal(message.reactions[0].count, 1, 'the caller\'s own reaction is gone');
    assert.equal(message.reactions[0].me, false);
});
