// Channel switches with an uncached message list replace the view with a
// shimmering skeleton while the network fetch is in flight. That state is
// purely visual: without aria-busy on #messages-list, screen-reader users get
// no indication that the view is loading and may read the skeleton as content.
// The list must be marked busy while the skeleton is up and clear once the
// fetch settles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const list = window.document.createElement('div');
list.id = 'messages-list';
window.document.body.appendChild(list);

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const CHANNEL = 'channel-skeleton';
const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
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

let settleFetch;
const pendingFetch = new Promise((resolve) => { settleFetch = resolve; });
globalThis.PlexiAPI = { getMessages: () => pendingFetch };
globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};
window.clearChannelMessages = globalThis.clearChannelMessages;
window.decryptChannelMessageContent = undefined;
globalThis.renderSkeletonMessages = () => '<div class="skeleton skeleton-message-row"></div>';
window.renderSkeletonMessages = globalThis.renderSkeletonMessages;

test('uncached message load marks the list busy during skeleton and clears it on completion', async () => {
    const load = MessageState.loadMessages(CHANNEL, () => {}, () => {});

    // Let the cache read settle so the skeleton branch is reached, while the
    // network request stays pending.
    await Promise.resolve();
    await Promise.resolve();

    const skeletonVisible = list.querySelectorAll('.skeleton').length > 0;
    assert.equal(skeletonVisible, true, 'the loading skeleton is painted');
    assert.equal(
        list.getAttribute('aria-busy'),
        'true',
        'the loading list must announce aria-busy while the skeleton is visible',
    );

    settleFetch([{ id: 'm1', channel_id: CHANNEL, author_id: 'x', content: 'hello', created_at: 1 }]);
    await load;

    assert.equal(
        list.getAttribute('aria-busy'),
        'false',
        'the list must clear aria-busy once the fetch completes',
    );
});
