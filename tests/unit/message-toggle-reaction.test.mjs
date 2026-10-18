// Regression tests for the toggleReaction optimistic rollback.
//
// toggleReaction paints the toggled reaction immediately, then awaits the API.
// PlexiAPI resolves with {error} for a refused request but still *throws* on a
// transport failure, and the rollback only ran for the {error} shape: a thrown
// call left the optimistic toggle on screen and the rejection escaped to the
// click handler. A throw now funnels into the same {error} branch, so the
// rollback, the re-render and the toast all still happen.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const CHANNEL = 'chan-toggle';
const EMOJI = '\u{1F44D}';

/** Point AppState at one message and capture the render callback calls. */
function makeState(reaction) {
    const message = { id: 'm1', reactions: reaction ? [reaction] : [] };
    const state = {
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [message] },
    };
    globalThis.AppState = state;
    window.AppState = state;
    const renders = [];
    return { message, renders, render: (channelId) => renders.push(channelId) };
}

test('a thrown remove restores the optimistic toggle and rerenders', async () => {
    const { message, renders, render } = makeState({ emoji: EMOJI, count: 1, me: true });
    globalThis.showToast = () => {};
    window.showToast = () => {};
    globalThis.PlexiAPI = {
        removeReaction: async () => { throw new Error('network'); },
        addReaction: async () => ({}),
    };

    await assert.doesNotReject(
        MessageState.toggleReaction('m1', EMOJI, render),
        'a thrown call must not escape to the click handler',
    );

    assert.equal(message.reactions.length, 1, 'the reaction is back');
    assert.deepEqual(message.reactions[0], { emoji: EMOJI, count: 1, me: true });
    assert.equal(renders.length, 2, 'the rollback repaints as well as the optimistic paint');
});

test('a thrown add restores the optimistic toggle and rerenders', async () => {
    const { message, renders, render } = makeState({ emoji: EMOJI, count: 3, me: false });
    globalThis.showToast = () => {};
    window.showToast = () => {};
    globalThis.PlexiAPI = {
        removeReaction: async () => ({}),
        addReaction: async () => { throw new Error('network'); },
    };

    await assert.doesNotReject(MessageState.toggleReaction('m1', EMOJI, render));

    assert.equal(message.reactions[0].count, 3, 'the previous count is restored');
    assert.equal(message.reactions[0].me, false, 'the previous ownership is restored');
    assert.equal(renders.length, 2, 'the rollback repaints as well as the optimistic paint');
});

test('a successful toggle keeps the optimistic state', async () => {
    const { message, renders, render } = makeState({ emoji: EMOJI, count: 1, me: true });
    globalThis.showToast = () => {};
    window.showToast = () => {};
    globalThis.PlexiAPI = {
        removeReaction: async () => ({}),
        addReaction: async () => ({}),
    };

    await MessageState.toggleReaction('m1', EMOJI, render);

    assert.equal(message.reactions.length, 0, 'the only reaction is gone');
    assert.equal(renders.length, 1, 'only the optimistic paint ran');
});
