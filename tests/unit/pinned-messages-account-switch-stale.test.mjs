// Usability/privacy regression: MessageActions.showPinnedMessages() awaited
// PlexiAPI.getPinnedMessages(channelId) and painted the result whenever the
// channel had not changed. A same-tab account switch reuses this module and
// the shared pinned modal, and the new account can be looking at the SAME
// channel id (a shared server channel), so the channel check alone let the
// previous account's pinned message bodies open in the new account's modal.
// The request must capture the signed-in account at start and drop its
// continuation once that account changed.
//
// Scalar/boolean assertions only (rendered pin ids) -- no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = window.MessageActions;

const CHANNEL = 'channel-shared';
const pinsA = [{ id: 'pin-a', content: 'account A private pin' }];
const pinsB = [{ id: 'pin-b', content: 'account B pin' }];

const state = {
    currentUser: { id: 'user-A' },
    currentChannel: { id: CHANNEL },
    currentServer: { id: 'server-1' },
    messages: {},
};
globalThis.AppState = state;
window.AppState = state;
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

/** A deferred getPinnedMessages: the first request stays pending until settle(). */
function installApi() {
    let resolveFirst;
    let calls = 0;
    const pendingFirst = new Promise((resolve) => { resolveFirst = resolve; });
    globalThis.PlexiAPI = window.PlexiAPI = {
        getPinnedMessages: () => {
            calls += 1;
            return calls === 1 ? pendingFirst : Promise.resolve(pinsB);
        },
    };
    return { settle: () => resolveFirst(pinsA) };
}

/** Record only the id of the payload passed to showPinnedMessagesModal. */
function spyRenders() {
    const renders = [];
    MessageActions.showPinnedMessagesModal = (payload) => {
        renders.push(Array.isArray(payload) && payload[0] ? payload[0].id : null);
    };
    return renders;
}

test('a pinned fetch that lands after an account switch must not render', async () => {
    state.currentUser = { id: 'user-A' };
    state.currentChannel = { id: CHANNEL };
    const api = installApi();
    const renders = spyRenders();

    const loadA = MessageActions.showPinnedMessages();
    // Same-tab switch to the second account while A's request is in flight.
    // The channel id is unchanged (shared server channel), so only an account
    // check can catch this case. No new pinned request is made.
    state.currentUser = { id: 'user-B' };
    api.settle();
    await loadA;

    assert.equal(
        renders.some((id) => id === 'pin-a'),
        false,
        'the previous account pins must not open in the new account modal',
    );
});

test('the same account still renders its pinned messages normally', async () => {
    state.currentUser = { id: 'user-A' };
    state.currentChannel = { id: CHANNEL };
    globalThis.PlexiAPI = window.PlexiAPI = {
        getPinnedMessages: () => Promise.resolve(pinsA),
    };
    const renders = spyRenders();

    await MessageActions.showPinnedMessages();

    assert.deepEqual(renders, ['pin-a'], 'an unchanged account is unaffected');
});
