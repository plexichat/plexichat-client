// Regression: a reaction request outlives a channel switch.
//
// addReaction/removeReaction paint optimistically on the channel captured
// before the await, but their rollback helpers re-read
// AppState.currentChannel. If the reader switched channels while the PUT or
// DELETE was pending, a refusal rolled the *new* channel's reaction back
// (corrupting an unrelated message that happened to share the id) and left
// the optimistic paint on the old one. The repaint had the mirror problem: it
// painted the abandoned channel's rows over the channel now on screen.
//
// Scalar/deep-equal assertions on the two channels' reaction arrays -- no
// happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const RENDERS = [];
globalThis.MessageUI = window.MessageUI = {
    renderMessages: (channelId) => RENDERS.push(channelId),
};

await import('../../src/js/modules/messages/message-reactions.js');
const MessageReactions = window.MessageReactions;

const A = 'chan-a';
const B = 'chan-b';
const EMOJI = '\u{1F44D}';

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

function makeState(reactionsA, reactionsB) {
    const messageA = { id: 'm1', reactions: reactionsA };
    const messageB = { id: 'm1', reactions: reactionsB };
    const state = {
        currentChannel: { id: A },
        messages: { [A]: [messageA], [B]: [messageB] },
    };
    globalThis.AppState = state;
    window.AppState = state;
    window.showToast = () => {};
    RENDERS.length = 0;
    return { state, messageA, messageB };
}

test('a refused add after a channel switch rolls back the channel it painted', async () => {
    const gate = deferred();
    const { state, messageA, messageB } = makeState([], [{ emoji: EMOJI, count: 2, me: false }]);
    globalThis.PlexiAPI = { addReaction: () => gate.promise };

    const pending = MessageReactions.addReaction('m1', EMOJI);
    assert.equal(messageA.reactions.length, 1, 'the optimistic reaction is painted on A');

    // The reader moves to B while the PUT is still in flight.
    state.currentChannel = { id: B };
    const rendersBeforeSettle = RENDERS.length;

    gate.resolve({ error: { message: 'permission denied' } });
    await pending;

    assert.deepEqual(messageA.reactions, [], 'the refused add is rolled back on A');
    assert.deepEqual(
        messageB.reactions,
        [{ emoji: EMOJI, count: 2, me: false }],
        'B, which the reader is now in, is untouched'
    );
    assert.equal(RENDERS.length, rendersBeforeSettle, 'the abandoned channel is not repainted over B');
});

test('a refused remove after a channel switch restores the channel it painted', async () => {
    const gate = deferred();
    const { state, messageA, messageB } = makeState(
        [{ emoji: EMOJI, count: 2, me: true }],
        [{ emoji: EMOJI, count: 5, me: false }]
    );
    globalThis.PlexiAPI = { removeReaction: () => gate.promise };

    const pending = MessageReactions.removeReaction('m1', EMOJI);
    assert.deepEqual(messageA.reactions, [{ emoji: EMOJI, count: 1, me: false }], 'the optimistic removal is painted on A');

    state.currentChannel = { id: B };
    const rendersBeforeSettle = RENDERS.length;

    gate.resolve({ error: { message: 'permission denied' } });
    await pending;

    assert.deepEqual(
        messageA.reactions,
        [{ emoji: EMOJI, count: 2, me: true }],
        'A is restored to its exact prior state'
    );
    assert.deepEqual(
        messageB.reactions,
        [{ emoji: EMOJI, count: 5, me: false }],
        'B is untouched'
    );
    assert.equal(RENDERS.length, rendersBeforeSettle, 'the abandoned channel is not repainted over B');
});
