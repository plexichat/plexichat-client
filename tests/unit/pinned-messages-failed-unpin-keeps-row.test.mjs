// Regression: unpinning from the pinned-messages modal used to splice the
// row out of the local list BEFORE the DELETE settled (and swallow its
// rejection). MessageState.unpinMessage also resolved undefined on both the
// success and the API-{error} branches, so a failed unpin was
// indistinguishable from success: the row vanished from the pinned list
// while the server (and the main message list's `pinned` flag) still had it
// pinned, and the pre-unpin render signature left on the list then made the
// next open skip its rebuild and keep showing the shortened list.
// The row must now leave only after the unpin confirms. Scalar assertions
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

const toasts = [];
globalThis.showToast = (message, type) => { toasts.push({ message, type }); };
window.showToast = globalThis.showToast;

let apiCalls = 0;
let apiBehavior = () => Promise.resolve({});
globalThis.PlexiAPI = window.PlexiAPI = {
    unpinMessage: () => { apiCalls += 1; return apiBehavior(); },
};

const state = {
    currentChannel: { id: 'chan-1' },
    currentUser: { id: 'me' },
    messages: {},
};
globalThis.AppState = state;
window.AppState = state;

await import('../../src/js/modules/messages/message-actions.js');
await import('../../src/js/modules/messages/message-state.js');
const MessageActions = window.MessageActions;
const MessageState = window.MessageState;
// Same wiring as messages.js: the modal's global delegates to MessageState.
window.unpinMessage = (id) => MessageState.unpinMessage(id);

function freshPins(count = 3) {
    return Array.from({ length: count }, (_, i) => ({
        id: `pin-${i}`,
        author_username: `author-${i}`,
        content: `pinned body ${i}`,
        created_at: 1700000000000 + i,
    }));
}

function reset() {
    apiCalls = 0;
    toasts.length = 0;
    state.currentChannel = { id: 'chan-1' };
    state.messages = {
        'chan-1': freshPins().map((m) => ({ ...m, pinned: true })),
    };
    document.body.innerHTML = '';
    MessageActions.showPinnedMessagesModal(freshPins());
    return document.getElementById('pinned-messages-list');
}

const rowIds = (list) => [...list.querySelectorAll('.pinned-message')]
    .map((el) => el.dataset.messageId);
const flush = async () => { await new Promise((r) => setTimeout(r, 0)); };

test('a failed unpin (API error) keeps the pinned row and the reopened list', async () => {
    const list = reset();
    apiBehavior = () => Promise.resolve({ error: { message: 'cannot unpin' } });

    list.querySelector('.unpin-btn').click();
    await flush();

    assert.equal(apiCalls, 1, 'one DELETE attempted');
    assert.equal(list.querySelectorAll('.pinned-message').length, 3, 'row stays after failed unpin');
    assert.equal(list._pinned.messages.length, 3, 'backing pin list unchanged');
    assert.ok(rowIds(list).includes('pin-0'), 'target row still shown');
    assert.equal(state.messages['chan-1'][0].pinned, true, 'main list still marks it pinned');
    assert.equal(toasts.filter((t) => t.type === 'error').length, 1, 'failure announced once');

    // Reopen with the server's (still full) pin set: the stale render
    // signature must not suppress the rebuild and hide the row again.
    MessageActions.showPinnedMessagesModal(freshPins());
    assert.equal(list.querySelectorAll('.pinned-message').length, 3, 'reopened list still shows the pin');
    assert.ok(rowIds(list).includes('pin-0'), 'reopened list includes the failed-unpin row');
});

test('a rejected unpin keeps the row and re-enables the button', async () => {
    const list = reset();
    apiBehavior = () => Promise.reject(new Error('network down'));
    const btn = list.querySelector('.unpin-btn');

    btn.click();
    await flush();

    assert.equal(apiCalls, 1, 'one DELETE attempted');
    assert.equal(list.querySelectorAll('.pinned-message').length, 3, 'row stays after rejected unpin');
    assert.equal(list._pinned.messages.length, 3, 'backing pin list unchanged');
    assert.equal(btn.disabled, false, 'unpin button usable again for a retry');
});

test('a confirmed unpin removes the row and clears the pinned flag', async () => {
    const list = reset();
    apiBehavior = () => Promise.resolve({});

    list.querySelector('.unpin-btn').click();
    await flush();

    assert.equal(apiCalls, 1, 'one DELETE attempted');
    assert.equal(list.querySelectorAll('.pinned-message').length, 2, 'row leaves after confirmed unpin');
    assert.equal(list._pinned.messages.length, 2, 'backing pin list updated');
    assert.ok(!rowIds(list).includes('pin-0'), 'target row gone');
    assert.equal(state.messages['chan-1'][0].pinned, false, 'main list pinned flag cleared');
    assert.equal(list._pinnedRenderKey, undefined, 'stale render signature dropped');
});

test('a second click while the unpin is in flight does not repeat the DELETE', async () => {
    const list = reset();
    let resolveApi;
    apiBehavior = () => new Promise((resolve) => { resolveApi = resolve; });
    const btn = list.querySelector('.unpin-btn');

    btn.click();
    assert.equal(btn.disabled, true, 'button disabled while the unpin is pending');
    btn.click();
    assert.equal(apiCalls, 1, 'in-flight guard allows exactly one DELETE');

    resolveApi({});
    await flush();
    assert.equal(list.querySelectorAll('.pinned-message').length, 2, 'row leaves once the pending unpin confirms');
});
