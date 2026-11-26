// Regression tests for the optimistic reaction removal.
//
// removeReaction removes the reaction locally, then confirms with the server.
// Its {error} branch rolled the removal back, but its `catch` only toasted, so
// a *thrown* call left the reaction gone on screen. (addReaction already rolled
// back on both paths.) Both failures now restore the optimistic removal.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// _renderReactions looks the renderer up as a global; record the repaints so a
// rollback that forgets to repaint is visible.
const RENDERS = [];
globalThis.MessageUI = window.MessageUI = {
    renderMessages: (channelId) => RENDERS.push(channelId),
};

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

// retryWhenTransient arms a 400ms backoff between the first attempt and its
// retry. Waiting it out in real time made every failure-path test here (and in
// message-toggle-reaction.test.mjs) cost ~0.4s for no added coverage. Run the
// backoff on the mock clock instead -- the retry is the only timer these paths
// arm -- and let the first attempt settle before advancing it.
async function runWithRetry(t, operation) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());
    const pending = operation();
    // Flush microtasks so the first attempt has thrown and armed its backoff.
    await new Promise((resolve) => { setImmediate(resolve); });
    t.mock.timers.tick(400);
    return pending;
}

test('a thrown remove restores the optimistic removal', async (t) => {
    const message = { id: 'm1', reactions: [{ emoji: '\u{1F44D}', count: 1, me: true }] };
    makeState(message);
    globalThis.PlexiAPI = {
        removeReaction: async () => { throw new Error('network'); },
    };

    await runWithRetry(t, () => MessageReactions.removeReaction('m1', '\u{1F44D}'));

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

test('a transient remove failure is retried before rolling back', async (t) => {
    const message = { id: 'r1', reactions: [{ emoji: '\u{1F44D}', count: 1, me: true }] };
    makeState(message);
    let calls = 0;
    globalThis.PlexiAPI = {
        removeReaction: async () => {
            calls += 1;
            // The first attempt is a dropped connection; the retry succeeds.
            return calls === 1 ? { error: { code: 0, message: 'network' } } : {};
        },
    };

    await runWithRetry(t, () => MessageReactions.removeReaction('r1', '\u{1F44D}'));

    assert.equal(calls, 2, 'the idempotent DELETE is retried once');
    assert.equal(message.reactions.length, 0, 'the removal stands once the retry succeeds');
});

test('a refused add repaints the rolled-back reaction', async () => {
    const message = { id: 'a1', reactions: [] };
    makeState(message);
    globalThis.PlexiAPI = { addReaction: async () => ({ error: { message: 'no' } }) };
    RENDERS.length = 0;

    await MessageReactions.addReaction('a1', '\u{1F44D}');

    assert.equal(message.reactions.length, 0, 'the optimistic reaction is gone again');
    assert.equal(RENDERS.length, 2, 'the optimistic paint and the rollback both repaint');
});

test('a thrown add repaints the rolled-back reaction', async (t) => {
    const message = { id: 'a2', reactions: [] };
    makeState(message);
    globalThis.PlexiAPI = { addReaction: async () => { throw new Error('network'); } };
    RENDERS.length = 0;

    await runWithRetry(t, () => MessageReactions.addReaction('a2', '\u{1F44D}'));

    assert.equal(message.reactions.length, 0, 'the optimistic reaction is gone again');
    assert.equal(RENDERS.length, 2, 'the optimistic paint and the rollback both repaint');
});

// messages.js loads after the message modules and used to rebind these two
// globals to the non-optimistic MessageState stubs, so the emoji picker and the
// context menu skipped the optimistic path. Reactions have a single owner now.
test('message-reactions.js is the only owner of the reaction globals', () => {
    const messages = fs.readFileSync(new URL('../../src/js/messages.js', import.meta.url), 'utf8');
    const state = fs.readFileSync(new URL('../../src/js/modules/messages/message-state.js', import.meta.url), 'utf8');
    const reactions = fs.readFileSync(new URL('../../src/js/modules/messages/message-reactions.js', import.meta.url), 'utf8');

    // Match an *assignment* (`window.addReaction = ...`), not a comparison:
    // messages.js legitimately guards the call with `typeof window.addReaction
    // === 'function'`, whose `===` the old bare `=` pattern mistook for a
    // shadowing write.
    assert.doesNotMatch(messages, /window\.addReaction\s*=(?!=)/, 'messages.js must not shadow window.addReaction');
    assert.doesNotMatch(messages, /window\.removeReaction\s*=(?!=)/, 'messages.js must not shadow window.removeReaction');
    assert.match(reactions, /window\.addReaction\s*=(?!=)/, 'message-reactions.js owns window.addReaction');
    assert.match(reactions, /window\.removeReaction\s*=(?!=)/, 'message-reactions.js owns window.removeReaction');
    assert.doesNotMatch(state, /async addReaction\s*\(/, 'MessageState must not duplicate addReaction');
    assert.doesNotMatch(state, /async removeReaction\s*\(/, 'MessageState must not duplicate removeReaction');
});

// Adding an emoji the caller already reacted with is a no-op on the server
// (PUT is idempotent), so it must be a no-op locally too. The emoji picker and
// the context-menu "Add Reaction" both call addReaction unconditionally, so a
// local increment here showed a phantom extra vote for the same user.
test('re-adding an emoji the user already owns does not double-count', async () => {
    const message = { id: 'a3', reactions: [{ emoji: '\u{1F44D}', count: 1, me: true }] };
    makeState(message);
    let calls = 0;
    globalThis.PlexiAPI = {
        addReaction: async () => { calls += 1; return {}; },
    };
    RENDERS.length = 0;

    await MessageReactions.addReaction('a3', '\u{1F44D}');

    assert.equal(message.reactions[0].count, 1, 'the existing reaction is left alone');
    assert.equal(message.reactions[0].me, true);
    assert.equal(calls, 0, 'no redundant idempotent request is sent');
    assert.equal(RENDERS.length, 0, 'nothing changed, so nothing repaints');
});

// The same add must still register the caller when other people (only) had
// reacted with the emoji: there is no `me` yet, so the tally grows by one.
test('adding an emoji other users reacted with counts the caller once', async () => {
    const message = { id: 'a4', reactions: [{ emoji: '\u{1F44D}', count: 3, me: false }] };
    makeState(message);
    globalThis.PlexiAPI = { addReaction: async () => ({}) };

    await MessageReactions.addReaction('a4', '\u{1F44D}');

    assert.equal(message.reactions[0].count, 4, 'the caller is added to the tally');
    assert.equal(message.reactions[0].me, true);
});
