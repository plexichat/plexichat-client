// UX regression: MessageActions.showPinnedMessages() used to answer a failed
// getPinnedMessages() with a toast alone. The toast vanished, the modal never
// opened (or kept stale rows on a refresh), leaving no announcement and no way
// to retry. A failed fetch now paints a role=alert panel with a real Retry
// button in the shared pinned modal; a later success replaces it with rows.
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff (OOM risk).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: 'chan-1' },
    currentServer: { id: 'server-1' },
};
globalThis.AppState = state;
window.AppState = state;
const toasts = [];
globalThis.showToast = window.showToast = (msg) => { toasts.push(String(msg)); };

await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = window.MessageActions;

/** Queue one getPinnedMessages response per call; record channel ids. */
function installApi(responses) {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getPinnedMessages: (channelId) => {
            calls.push(String(channelId));
            return responses.shift();
        },
    };
    return calls;
}

function flush() { return new Promise((resolve) => setImmediate(resolve)); }
const pins = () => [{ id: 'pin-1', author_username: 'author', content: 'real pin', created_at: 0 }];

test('a failed pinned fetch opens an announced retryable error panel', async () => {
    document.body.innerHTML = '';
    toasts.length = 0;
    const calls = installApi([Promise.resolve({ error: { message: 'offline' } })]);
    await MessageActions.showPinnedMessages();

    const modal = document.getElementById('pinned-messages-modal');
    assert.ok(modal, 'modal exists after a failed fetch');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    const list = modal.querySelector('#pinned-messages-list');
    const alert = list.querySelector('[role="alert"]');
    assert.ok(alert, 'the failure is an announced alert');
    assert.match(alert.textContent, /Could not load pinned messages/, 'alert names the failure');
    const retry = list.querySelector('.pinned-list-retry');
    assert.equal(retry?.tagName, 'BUTTON', 'retry is a real button');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading pinned messages', 'retry has an accessible name');
    assert.equal(list.querySelectorAll('.pinned-message').length, 0, 'no fake loaded rows');
    assert.equal(calls.length, 1, 'the fetch was attempted');
    assert.equal(toasts.length, 1, 'toast still reports the failure');
});

test('the retry button refetches and replaces the error panel with real pins', async () => {
    document.body.innerHTML = '';
    const calls = installApi([
        Promise.resolve({ error: { message: 'offline' } }),
        Promise.resolve(pins()),
    ]);
    await MessageActions.showPinnedMessages();
    const list = document.getElementById('pinned-messages-list');
    assert.equal(list.querySelectorAll('.pinned-list-retry').length, 1, 'retry panel is mounted');

    list.querySelector('.pinned-list-retry').click();
    await flush();

    assert.equal(calls.length, 2, 'retry issued a second fetch');
    assert.equal(list.querySelectorAll('.pinned-list-retry').length, 0, 'error panel is gone after success');
    assert.equal(list.querySelectorAll('[role="alert"]').length, 0, 'no stale alert');
    assert.equal(list.querySelectorAll('.pinned-message').length, 1, 'real pin row is rendered');
});

test('a failed refresh replaces stale pins with the retryable alert', async () => {
    document.body.innerHTML = '';
    installApi([Promise.resolve(pins()), Promise.resolve({ error: { message: 'offline' } })]);
    await MessageActions.showPinnedMessages();
    const list = document.getElementById('pinned-messages-list');
    assert.equal(list.querySelectorAll('.pinned-message').length, 1, 'baseline pin is mounted');

    await MessageActions.showPinnedMessages();

    assert.equal(list.querySelectorAll('.pinned-message').length, 0, 'stale pins are not left on screen');
    assert.equal(list.querySelectorAll('[role="alert"]').length, 1, 'failure is announced');
    assert.equal(list.querySelectorAll('.pinned-list-retry').length, 1, 'retry is offered on refresh failure');
});
