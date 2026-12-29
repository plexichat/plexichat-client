// Deep-link/jump regression: a message permalink can point at a message older
// than the first loaded page. The channel mounts only the newest page until the
// reader scrolls up, so scrollToMessage()'s render-settle retry found nothing
// and showed the not-found notice for a message that exists. The retry now
// pages older history through MessageState.loadMoreMessages() (bounded), waits
// for the throttled render to mount the row, then scrolls and highlights it.
// Deterministic counts only: no wall-clock assertions.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app/servers/s1/channels/c1?message=m-old' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const container = document.createElement('div');
container.className = 'messages-container';
const list = document.createElement('div');
list.id = 'messages-list';
container.appendChild(list);
document.body.appendChild(container);

const AppState = {
    currentChannel: { id: 'c1' },
    messages: { c1: [] },
};
globalThis.AppState = AppState;
window.AppState = AppState;

// The loader pages backwards exactly like MessageState.loadMoreMessages():
// it prepends one page to the channel array and renders its rows.
let pages = [];
let loadCalls = 0;
window.MessageState = {
    async loadMoreMessages(channelId, scrollContainer) {
        loadCalls += 1;
        assert.equal(channelId, 'c1', 'the current channel is paged');
        assert.equal(scrollContainer === container, true, 'the real scroll container is anchored');
        const page = pages.shift();
        if (!page) return;
        AppState.messages[channelId] = [...page, ...AppState.messages[channelId]];
        for (const message of page) {
            const row = document.createElement('div');
            row.className = 'message';
            row.dataset.messageId = message.id;
            list.prepend(row);
        }
    },
};

const markdown = await import('../../src/js/ui/markdown.js');
const { scrollToMessage } = markdown;

const realSetTimeout = globalThis.setTimeout;

/** Run a jump while capturing (not firing) the 200ms render-settle retry. */
function jumpWithCapturedRetry(messageId) {
    let retryFn = null;
    globalThis.setTimeout = (fn, ms) => {
        if (ms === 200) { retryFn = fn; return 0; }
        return realSetTimeout(fn, ms);
    };
    try {
        scrollToMessage(messageId);
    } finally {
        globalThis.setTimeout = realSetTimeout;
    }
    return retryFn;
}

function reset(pagesToServe) {
    pages = pagesToServe;
    loadCalls = 0;
    AppState.messages.c1 = [{ id: 'm-recent-2' }, { id: 'm-recent-1' }];
    list.innerHTML = '';
    document.getElementById('message-jump-notice')?.remove();
    document.getElementById('message-jump-live-region')?.remove();
}

/** Let the async page-loading chain and its .then() settle. */
function flush() {
    return new Promise((resolve) => { realSetTimeout(resolve, 0); });
}

test('an old permalink target is found by paging older history, then scrolled and highlighted', async () => {
    reset([
        [{ id: 'm-page-2' }, { id: 'm-page-1' }],
        [{ id: 'm-old' }, { id: 'm-page-0' }],
    ]);
    const retryFn = jumpWithCapturedRetry('m-old');
    assert.equal(typeof retryFn, 'function', 'the first miss schedules the render-settle retry');
    assert.equal(loadCalls, 0, 'nothing is loaded before the retry runs');

    retryFn();
    await flush();

    assert.equal(loadCalls, 2, 'history is paged until the target appears');
    const row = list.querySelector('[data-message-id="m-old"]');
    assert.ok(row, 'the target row is mounted');
    assert.equal(row.classList.contains('highlight'), true, 'the target is flash-highlighted');
    assert.equal(document.activeElement === row, true, 'the target takes focus');
    assert.equal(document.getElementById('message-jump-notice'), null, 'no failure notice for a landed jump');
});

test('an id that is not in the channel stops at the end of history and shows the retry notice', async () => {
    reset([[{ id: 'm-page-1' }]]); // one older page exists, then history is exhausted
    const retryFn = jumpWithCapturedRetry('m-missing');

    retryFn();
    await flush();

    assert.equal(loadCalls, 2, 'the exhausted page is requested once more and the loop stops');
    assert.ok(document.getElementById('message-jump-notice'), 'the final miss stays recoverable');
    assert.equal(document.getElementById('message-jump-live-region')?.textContent, 'Message not found.');
});

test('paging is bounded when the target never appears', async () => {
    let generated = 0;
    const endless = {
        shift() {
            generated += 1;
            return [{ id: `m-generated-${generated}` }];
        },
    };
    reset(endless);
    const retryFn = jumpWithCapturedRetry('m-never');

    retryFn();
    await flush();

    assert.equal(loadCalls, markdown.MAX_JUMP_LOAD_PAGES, 'at most MAX_JUMP_LOAD_PAGES requests are made');
    assert.ok(document.getElementById('message-jump-notice'), 'the bounded miss is still reported');
});

test('a jump without a message list keeps the synchronous not-found notice', async () => {
    reset([]);
    list.remove();
    try {
        const retryFn = jumpWithCapturedRetry('m-nothing');
        retryFn();
        // Synchronous on purpose: stubs without the message-list plumbing must
        // see the notice immediately after the retry, not one microtask later.
        assert.equal(loadCalls, 0, 'no loader is consulted without a list');
        assert.ok(document.getElementById('message-jump-notice'), 'the notice is rendered synchronously');
    } finally {
        container.appendChild(list);
    }
});
