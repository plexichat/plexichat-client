// Regression: cancelling a reply via the indicator's x button removed the
// focused button with no focus handoff, dropping keyboard focus onto <body>
// (setReplyTo had moved focus into the composer; clearReplyTo never gave it
// back). Focus must land on the composer when the cleared indicator held it,
// and must NOT be stolen when a programmatic clear (post-send / Escape)
// happens while focus is elsewhere.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { replyingTo: null };

// The bridge IIFE bails out unless these modules are present.
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};

await import('../../src/js/messages.js');
const { setReplyTo, clearReplyTo } = window;

function setupDom() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.id = 'message-input-container';
    const input = document.createElement('input');
    input.id = 'message-input';
    const otherBtn = document.createElement('button');
    otherBtn.id = 'other-btn';
    container.appendChild(input);
    document.body.appendChild(container);
    document.body.appendChild(otherBtn);
    globalThis.AppState.replyingTo = null;
    return { input, otherBtn };
}

test('cancelling a reply from its focused x button restores composer focus', () => {
    const { input } = setupDom();
    setReplyTo({ id: 'm1', author_username: 'alice', content: 'hello' });
    assert.equal(globalThis.AppState.replyingTo?.id, 'm1', 'reply target set');
    assert.equal(document.activeElement === input, true, 'setReplyTo focuses the composer (precondition)');

    const cancelBtn = document.querySelector('.cancel-reply');
    assert.ok(cancelBtn, 'cancel button rendered');
    cancelBtn.focus();
    assert.equal(document.activeElement === cancelBtn, true, 'cancel button holds focus before click (precondition)');

    cancelBtn.click();

    assert.equal(globalThis.AppState.replyingTo, null, 'reply target cleared');
    assert.equal(document.querySelector('.reply-indicator'), null, 'indicator removed');
    assert.equal(document.activeElement === input, true, 'focus returns to the composer, not <body>');
});

test('clearReplyTo does not steal focus when focus is outside the indicator', () => {
    const { input, otherBtn } = setupDom();
    setReplyTo({ id: 'm2', author_username: 'bob', content: 'hi' });
    otherBtn.focus();
    assert.equal(document.activeElement === otherBtn, true, 'focus sits outside the indicator (precondition)');

    clearReplyTo();

    assert.equal(globalThis.AppState.replyingTo, null, 'reply target cleared');
    assert.equal(document.querySelector('.reply-indicator'), null, 'indicator removed');
    assert.equal(document.activeElement === otherBtn, true, 'focus is left where the user put it');
    assert.equal(document.activeElement === input, false, 'composer was not force-focused');

    // Idempotent with no indicator present: no throw, no focus change.
    assert.doesNotThrow(() => clearReplyTo());
    assert.equal(document.activeElement === otherBtn, true, 'repeat clear leaves focus alone');
});
