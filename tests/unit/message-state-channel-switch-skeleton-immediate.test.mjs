// Channel-switch loading state: switching to a channel with nothing in memory
// must replace the outgoing channel's rows with the loading skeleton
// immediately. The IndexedDB cache read is async, and the old code awaited it
// before painting anything, so the previous conversation stayed on screen
// (under the new channel header) for the whole read, with no busy state.
//
// Plain-object DOM stub, scalar/boolean assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

// --- Minimal environment ---------------------------------------------------
const container = { scrollTop: 0, scrollHeight: 5000, clientHeight: 500 };
const list = {
    innerHTML: '',
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    removeAttribute(name) { delete this.attributes[name]; },
    getAttribute(name) { return this.attributes[name] ?? null; },
    querySelectorAll: () => [],
    closest: () => container,
    parentElement: container,
};
globalThis.window = {};
globalThis.document = { getElementById: (id) => (id === 'messages-list' ? list : null) };
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: 'channel-a' },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    lastRead: {},
    relationships: [],
    members: {},
    messagingSettings: {},
};
globalThis.AppState = state;
globalThis.window.AppState = state;

globalThis.PlexiAPI = { getMessages: () => Promise.resolve([]) };
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};
globalThis.renderSkeletonMessages = () => '<div class="skeleton skeleton-message-row"></div>';
window.renderSkeletonMessages = globalThis.renderSkeletonMessages;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

test('switching to an uncached channel paints the skeleton before the cache read resolves', async () => {
    // The outgoing channel's rows are what the shared list currently shows.
    list.innerHTML = '<div class="message" data-message-id="a-1">A body</div>';
    delete list.attributes['aria-busy'];

    let resolveCache;
    globalThis.getCachedMessages = () => new Promise((resolve) => { resolveCache = resolve; });

    const rendered = [];
    const load = MessageState.loadMessages(
        'channel-b',
        (cid) => { rendered.push(String(cid)); list.innerHTML = '<div class="message" data-message-id="b-1">B body</div>'; },
        () => {},
    );

    // Let the synchronous part and microtasks run; the cache read stays pending.
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(
        list.innerHTML.includes('skeleton'),
        true,
        'the loading skeleton replaces the outgoing channel immediately',
    );
    assert.equal(
        list.innerHTML.includes('a-1'),
        false,
        'the previous channel\'s rows are gone before the cache read settles',
    );
    assert.equal(
        list.getAttribute('aria-busy'),
        'true',
        'the list is marked busy while the skeleton is visible',
    );

    resolveCache([]);
    await load;

    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy clears once the fetch settles');
    assert.equal(rendered.includes('channel-b'), true, 'the fetched channel is painted');
});

test('a cache hit still paints the cached channel over the skeleton', async () => {
    list.innerHTML = '<div class="message" data-message-id="a-2">A body</div>';
    delete list.attributes['aria-busy'];

    const cached = [{ id: 'b-cached', channel_id: 'channel-c', author_id: 'x', content: 'cached', created_at: 1 }];
    globalThis.getCachedMessages = async () => cached;

    const rendered = [];
    await MessageState.loadMessages(
        'channel-c',
        (cid) => { rendered.push(String(cid)); list.innerHTML = '<div class="message" data-message-id="b-cached">cached</div>'; },
        () => {},
    );

    assert.equal(rendered.includes('channel-c'), true, 'the cached channel is rendered');
    assert.equal(
        list.innerHTML.includes('b-cached'),
        true,
        'cached rows replace the skeleton',
    );
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy clears after revalidation');
});
