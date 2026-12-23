// Regression: the async DELETE behind the message Delete action had an
// invisible in-flight guard. While the request was pending the row and its
// Delete button stayed enabled-looking (repeat clicks were silently dropped),
// and a thrown request escaped as an unhandled rejection with no feedback.
// The row must advertise a pending state until the request settles, restore
// its controls on failure, and surface a retryable error. Scalar / attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
    currentUser: { id: 'me' },
    currentChannel: { id: 'c1' },
    messages: { c1: [{ id: 'm1', author_id: 'me' }] },
};
globalThis.AppState = AppState;
win.AppState = AppState;

let toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });
globalThis.showToast = win.showToast;
globalThis.confirm = () => true;

// The bridge IIFE bails out unless these are present. Keep the real
// MessageState so the DELETE flow (guard, pending callback, error handling)
// is exercised end to end through window.deleteMessage.
await import('../../src/js/modules/messages/message-state.js');
win.MessageUI = {};
win.MessageScroller = {};
await import('../../src/js/messages.js');

function render() {
    toasts = [];
    AppState.messages = { c1: [{ id: 'm1', author_id: 'me' }] };
    win.document.body.innerHTML =
        '<div id="messages-list">' +
            '<div class="message" data-message-id="m1" tabindex="0">' +
                '<button type="button" class="delete-btn" aria-label="Delete message"></button>' +
            '</div>' +
        '</div>';
    return win.document.querySelector('.message');
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('a pending delete marks the row busy and restores it when refused', async () => {
    const row = render();
    const btn = row.querySelector('.delete-btn');
    const gate = deferred();
    let calls = 0;
    globalThis.PlexiAPI = {
        deleteMessage: () => { calls += 1; return gate.promise; },
    };

    const pending = win.deleteMessage('m1');
    assert.equal(row.getAttribute('aria-busy'), 'true',
        'the row advertises the pending DELETE');
    assert.equal(btn.disabled, true, 'the Delete control is disabled while pending');
    assert.equal(row.classList.contains('message-deleting'), true,
        'the pending row is styleable');

    // A second activation while the first is in flight is still dropped.
    win.deleteMessage('m1');
    assert.equal(calls, 1, 'the in-flight guard still collapses repeats');

    gate.resolve({ error: { message: 'permission denied' } });
    await pending;
    await settle();

    assert.equal(row.getAttribute('aria-busy'), null, 'a refused delete clears the pending state');
    assert.equal(btn.disabled, false, 'the Delete control is usable for a retry');
    assert.equal(row.classList.contains('message-deleting'), false);
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true,
        'the refusal is surfaced');
});

test('a thrown DELETE surfaces a retryable error instead of an unhandled rejection', async () => {
    const row = render();
    const btn = row.querySelector('.delete-btn');
    globalThis.PlexiAPI = {
        deleteMessage: async () => { throw new Error('offline'); },
    };

    await win.deleteMessage('m1');
    await settle();

    assert.equal(row.getAttribute('aria-busy'), null, 'the pending state is released');
    assert.equal(btn.disabled, false, 'the action can be retried');
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('offline')), true,
        'the transport failure is announced');
});

test('a successful delete removes the row and keeps the success feedback', async () => {
    render();
    globalThis.PlexiAPI = { deleteMessage: async () => ({}) };

    await win.deleteMessage('m1');
    await settle();

    assert.equal(win.document.querySelector('.message'), null, 'the row is gone');
    assert.equal(AppState.messages.c1.length, 0, 'the message left local state');
    assert.equal(toasts.some((t) => t.type === 'success' && t.message.includes('deleted')), true);
});
