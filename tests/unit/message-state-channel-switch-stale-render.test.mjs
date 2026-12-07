// Rapid channel switching: loadMessages() revalidates from the network and then
// unconditionally paints the fetched channel into the shared #messages-list.
// If the user switches away while that GET is in flight, the stale channel's
// late response paints over the newly selected channel. A channel switch must
// guard against out-of-order load responses so only the still-active channel
// may render its messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const A = 'channel-a';
const B = 'channel-b';

let resolveA;
const deferredA = new Promise((resolve) => { resolveA = resolve; });

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: A },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    lastRead: {},
    relationships: [],
    members: {},
    messagingSettings: {},
};
globalThis.AppState = state;
window.AppState = state;

const msgA = [{ id: 'a-1', channel_id: A, author_id: 'x', content: 'A body', created_at: 1 }];
const msgB = [{ id: 'b-1', channel_id: B, author_id: 'y', content: 'B body', created_at: 1 }];

globalThis.PlexiAPI = {
    getMessages: (cid) => (String(cid) === A ? deferredA : Promise.resolve(msgB)),
};
globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};
window.clearChannelMessages = globalThis.clearChannelMessages;
window.decryptChannelMessageContent = undefined;

test('a slow channel load must not paint its messages after the user switches away', async () => {
    const paints = [];
    const paintA = (cid) => { paints.push('A:' + String(cid)); };
    const paintB = (cid) => { paints.push('B:' + String(cid)); };

    // Start loading A; its network response stays pending.
    const loadA = MessageState.loadMessages(A, paintA, () => {});

    // Switch to B before A's GET settles.
    state.currentChannel = { id: B };
    const loadB = MessageState.loadMessages(B, paintB, () => {});
    await loadB;

    const paintsAfterB = paints.slice();
    assert.equal(
        paintsAfterB.some((p) => p.indexOf('B:') === 0),
        true,
        'the newly selected channel paints normally',
    );

    // A's late response arrives now that B is the active channel.
    resolveA(msgA);
    await loadA;

    const lateStale = paints.slice(paintsAfterB.length).filter((p) => p.indexOf('A:') === 0);
    assert.equal(
        lateStale.length === 0,
        true,
        'a stale channel response must not repaint the message list after a switch',
    );
});
