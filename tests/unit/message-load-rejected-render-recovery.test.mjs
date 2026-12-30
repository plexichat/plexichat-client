// Regression: loadMessages() had no boundary around its view work.
//  - A rejected IndexedDB cache read propagated out of loadMessages() and
//    aborted the channel open even though the network fetch was still able to
//    paint a fresh conversation.
//  - A retry whose paint threw left the clicked Retry disabled and
//    aria-busy forever, and rejected from the async click listener (an
//    unhandled rejection) instead of rebuilding a usable error state.
//
// happy-dom hosts the shared list; assertions are scalar / attribute checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const list = window.document.createElement('div');
list.id = 'messages-list';
window.document.body.appendChild(list);

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const state = {
    currentUser: { id: 'user-recovery' },
    currentChannel: { id: 'channel-recovery' },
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
window.clearChannelMessages = async () => {};
window.decryptChannelMessageContent = undefined;
globalThis.renderSkeletonMessages = () => '<div class="skeleton skeleton-message-row"></div>';
window.renderSkeletonMessages = globalThis.renderSkeletonMessages;

const waitFor = async (predicate) => {
    for (let i = 0; i < 50 && !predicate(); i += 1) {
        await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
};

test('a rejected cache read falls through to the network instead of failing the view', async () => {
    const channel = 'channel-cache-read-reject';
    delete AppState.messages[channel];
    list.innerHTML = '';
    globalThis.getCachedMessages = async () => { throw new Error('indexeddb unavailable'); };
    globalThis.PlexiAPI = {
        getMessages: async () => [
            { id: 'm-fresh', channel_id: channel, author_id: 'u1', content: 'fresh', created_at: 2 },
        ],
    };
    const paints = [];
    const render = (id, force) => {
        paints.push(force === true);
        list.innerHTML = (AppState.messages[id] || [])
            .map((m) => `<div class="message" data-message-id="${m.id}">${m.content}</div>`)
            .join('');
    };

    await assert.doesNotReject(MessageState.loadMessages(channel, render, () => {}));

    assert.equal(list.querySelector('.message')?.getAttribute('data-message-id'), 'm-fresh',
        'the network result is painted despite the cache failure');
    assert.equal(paints.includes(true), true, 'the post-fetch paint ran');
});

test('a retry whose render throws rebuilds a usable error state', async () => {
    const channel = 'channel-retry-render-throw';
    delete AppState.messages[channel];
    list.innerHTML = '';
    globalThis.getCachedMessages = async () => [];
    let calls = 0;
    globalThis.PlexiAPI = {
        getMessages: async () => {
            calls += 1;
            if (calls === 1) return { error: { message: 'transient' } };
            return [{ id: 'm-retry', channel_id: channel, author_id: 'u1', content: 'x', created_at: 1 }];
        },
    };
    const render = () => { throw new Error('paint exploded'); };

    await MessageState.loadMessages(channel, render, () => {});
    const retry = list.querySelector('.messages-load-retry');
    assert.ok(retry, 'the first failure offers Retry');

    retry.click();
    await waitFor(() => calls >= 2);
    await new Promise((resolve) => { setTimeout(resolve, 10); });

    const again = list.querySelector('.messages-load-retry');
    assert.ok(again, 'a fresh Retry is offered after the second failure');
    assert.equal(again.disabled, false, 'the retry control is usable again');
    assert.equal(again.getAttribute('aria-busy'), null, 'the busy state is cleared');
    assert.equal(list.querySelectorAll('.messages-load-error').length, 1, 'error states never stack');
});
