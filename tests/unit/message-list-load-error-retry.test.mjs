// Failed message-list load: _fetchAndStore() returns null for an API error,
// and loadMessages() used to return silently. With nothing cached the
// shimmering skeleton stayed on screen forever -- no reason, no retry, and no
// way to recover without switching channels. The failure must replace the
// skeleton with an announced error plus a working Retry, while an already
// painted cache keeps the current "stay on screen" behaviour.
//
// happy-dom is used only to host the shared list element; every assertion is a
// scalar / attribute check (no DOM deep-diff).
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

const state = {
    currentUser: { id: 'user-load-error' },
    currentChannel: { id: 'channel-load-error' },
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

globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};
window.clearChannelMessages = globalThis.clearChannelMessages;
window.decryptChannelMessageContent = undefined;
globalThis.renderSkeletonMessages = () => '<div class="skeleton skeleton-message-row"></div>';
window.renderSkeletonMessages = globalThis.renderSkeletonMessages;

const waitFor = async (predicate) => {
    for (let i = 0; i < 50 && !predicate(); i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
};

test('a failed load replaces the skeleton with an announced retry', async () => {
    const channel = 'channel-load-error';
    delete AppState.messages[channel];
    list.innerHTML = '';
    let calls = 0;
    globalThis.PlexiAPI = {
        getMessages: async () => {
            calls += 1;
            return { error: { message: 'backend down' } };
        },
    };
    const renders = [];
    const render = (id) => {
        renders.push(String(id));
        list.innerHTML = '<div class="message">should not paint</div>';
    };

    await MessageState.loadMessages(channel, render, () => {});

    assert.equal(calls, 1, 'the failed fetch ran once');
    assert.equal(list.querySelectorAll('.skeleton').length, 0, 'the skeleton is cleared');
    const alert = list.querySelector('.messages-load-error');
    assert.ok(alert, 'an explicit error state is painted');
    assert.equal(alert.getAttribute('role'), 'alert', 'the failure is announced');
    const retry = list.querySelector('.messages-load-retry');
    assert.ok(retry, 'a Retry control is offered');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading messages', 'Retry has an accessible name');
    assert.equal(renders.length, 0, 'a failed load never renders an empty conversation');
});

test('Retry re-runs the load and renders the messages', async () => {
    const channel = 'channel-load-retry';
    delete AppState.messages[channel];
    list.innerHTML = '';
    let calls = 0;
    globalThis.PlexiAPI = {
        getMessages: async () => {
            calls += 1;
            if (calls === 1) return { error: { message: 'transient' } };
            return [{ id: 'm-retry', channel_id: channel, author_id: 'u1', content: 'loaded again', created_at: 1 }];
        },
    };
    const renders = [];
    const render = (id, force) => {
        renders.push({ id: String(id), force: force === true });
        const rows = (AppState.messages[id] || [])
            .map((m) => `<div class="message" data-message-id="${m.id}">${m.content}</div>`)
            .join('');
        if (rows) list.innerHTML = rows;
    };

    await MessageState.loadMessages(channel, render, () => {});
    const retry = list.querySelector('.messages-load-retry');
    assert.ok(retry, 'first failure offers Retry');

    retry.click();
    await waitFor(() => calls >= 2 && list.querySelector('.message'));

    assert.equal(calls, 2, 'Retry issued exactly one fresh request');
    assert.equal(list.querySelector('.messages-load-error'), null, 'the error state is gone after success');
    assert.equal(list.querySelector('.message')?.getAttribute('data-message-id'), 'm-retry', 'the fetched row is rendered');
    assert.equal(renders.length, 1, 'only the successful load rendered');
    assert.equal(renders[0].force, true, 'the post-fetch render is forced past the throttle');
});

test('a failed refresh keeps already-painted cached messages', async () => {
    const channel = 'channel-load-cached';
    delete AppState.messages[channel];
    list.innerHTML = '';
    globalThis.getCachedMessages = async () => [
        { id: 'm-cached', channel_id: channel, author_id: 'u1', content: 'cached', created_at: 1 },
    ];
    globalThis.PlexiAPI = { getMessages: async () => ({ error: { message: 'offline' } }) };
    const renders = [];
    const render = (id, force) => {
        renders.push(force === true);
        const rows = (AppState.messages[id] || [])
            .map((m) => `<div class="message" data-message-id="${m.id}">${m.content}</div>`)
            .join('');
        if (rows) list.innerHTML = rows;
    };

    await MessageState.loadMessages(channel, render, () => {});

    assert.equal(list.querySelector('.messages-load-error'), null, 'cached content is not replaced by the error state');
    assert.equal(list.querySelector('.message')?.getAttribute('data-message-id'), 'm-cached', 'the cached row stays');
    assert.deepEqual(renders, [false], 'only the instant cache paint ran');
});
