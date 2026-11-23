// Usability regression: MessageActions.showPinnedMessages() awaited
// PlexiAPI.getPinnedMessages(AppState.currentChannel.id) and then handed the
// result straight to showPinnedMessagesModal(), which (re)opens the shared
// pinned modal. If the user switched channels while that GET was in flight,
// the late response popped a modal full of the OLD channel's pins over the
// newly selected channel -- a late callback writing state for a context the
// user has already left. A superseded request for the same channel (A -> B ->
// A) had the same problem. Only a response for the still-active request and
// channel may paint.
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

const A = 'channel-a';
const B = 'channel-b';
const pinsA = [{ id: 'pin-a', content: 'old channel pins' }];
const pinsB = [{ id: 'pin-b', content: 'new channel pins' }];

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: A },
    currentServer: { id: 'server-1' },
    messages: {},
};
globalThis.AppState = state;
window.AppState = state;
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

/** A deferred getPinnedMessages: A stays pending until settleA(), B resolves. */
function installApi() {
    let resolveA;
    const pendingA = new Promise((resolve) => { resolveA = resolve; });
    globalThis.PlexiAPI = window.PlexiAPI = {
        getPinnedMessages: (cid) => (String(cid) === A ? pendingA : Promise.resolve(pinsB)),
    };
    return { settleA: () => resolveA(pinsA) };
}

/** Record only the id of the payload passed to showPinnedMessagesModal. */
function spyRenders() {
    const renders = [];
    MessageActions.showPinnedMessagesModal = (payload) => {
        renders.push(Array.isArray(payload) && payload[0] ? payload[0].id : null);
    };
    return renders;
}

test('a pinned fetch that lands after the channel was switched away must not render', async () => {
    state.currentChannel = { id: A };
    const api = installApi();
    const renders = spyRenders();

    const loadA = MessageActions.showPinnedMessages();
    // User switches to B while A's request is still in flight. No new pinned
    // request is made, so only a captured-channel check can catch this case.
    state.currentChannel = { id: B };
    api.settleA();
    await loadA;

    assert.equal(
        renders.some((id) => id === 'pin-a'),
        false,
        'pins from the abandoned channel must not open the modal after the switch',
    );
});

test('a superseded pinned request for the same channel must not render twice', async () => {
    state.currentChannel = { id: A };
    const api = installApi();
    const renders = spyRenders();

    const first = MessageActions.showPinnedMessages();       // A, pending (oldest)
    state.currentChannel = { id: B };
    const second = MessageActions.showPinnedMessages();      // B, resolves now
    await second;
    state.currentChannel = { id: A };                        // back to A -- no new call
    api.settleA();
    await first;

    assert.equal(renders.filter((id) => id === 'pin-b').length, 1,
        'the current channel still renders normally');
    assert.equal(renders.some((id) => id === 'pin-a'), false,
        'the oldest request is stale even though the channel id now matches again');
});
