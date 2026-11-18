// Regression tests for two gateway-ingress weaknesses:
//
//  1. JSON.parse keeps `__proto__` as an own key. The id normalizer copied it
//     into a fresh `{}`, changing that object's prototype. A frame with no own
//     `op` could then *inherit* `op: 0` (DISPATCH) and an attacker-chosen `t`,
//     forging a dispatch event out of thin air.
//  2. MESSAGE_BOOKMARK_ADD interpolated `message_id` into an innerHTML
//     attribute and `bookmark_id` into a CSS selector without escaping, so a
//     hostile payload could inject markup (XSS) or a second selector.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentUser: null, channels: {}, ws: null };
window.AppState = globalThis.AppState;
window.showToast = () => {};

// Real escaping implementations (not identity stubs) so the assertions below
// actually exercise the escaping rather than echoing the payload back.
const escapeHtmlImpl = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
window.escapeHtml = escapeHtmlImpl;
window.escapeAttribute = escapeHtmlImpl;

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
const OP = window.WS_OPCODES;

function resetSequenceState() {
    WebSocketManager.lastSequence = null;
    WebSocketManager.lastAppliedSequence = null;
    WebSocketManager.seenNotificationIds.clear();
}

function recordDispatches() {
    const calls = [];
    const original = WebSocketManager.handleDispatch;
    WebSocketManager.handleDispatch = (eventType, data) => calls.push({ eventType, data });
    return { calls, restore: () => { WebSocketManager.handleDispatch = original; } };
}

test('a __proto__ key cannot forge an opcode or event type', () => {
    resetSequenceState();
    const { calls, restore } = recordDispatches();
    try {
        // No own `op` at all; the poisoned prototype tried to supply
        // op=0 (DISPATCH), t and d. Before the fix this was routed as a
        // dispatch with the attacker's event type.
        WebSocketManager.onMessage({
            data: '{"__proto__":{"op":0,"t":"FORGED_EVENT","d":{"x":1}},"foo":1}',
        });
        assert.equal(
            calls.length, 0,
            'a frame with no opcode must never be routed as a DISPATCH',
        );
    } finally {
        restore();
    }
});

test('unsafe keys are stripped recursively; legitimate frames still route', () => {
    resetSequenceState();
    const { calls, restore } = recordDispatches();
    try {
        const nested = JSON.parse('{"__proto__":{"polluted":true},"ok":1}');
        WebSocketManager.onMessage({
            data: JSON.stringify({
                op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 1,
                d: { id: 'abc', nested },
            }),
        });
        assert.equal(calls.length, 1, 'a legitimate dispatch must still be routed');
        assert.equal(calls[0].eventType, 'MESSAGE_CREATE');
        const cleanNested = calls[0].data.nested;
        assert.equal(Object.getPrototypeOf(cleanNested), Object.prototype,
            'the normalized payload must have the stock prototype');
        assert.equal(cleanNested.polluted, undefined, 'poisoned keys must not survive');
        assert.equal(cleanNested.ok, 1, 'ordinary fields must be preserved');
    } finally {
        restore();
    }
});

test('bookmark payloads cannot inject markup or a second CSS selector', () => {
    const modal = document.createElement('div');
    modal.id = 'bookmarks-modal';
    modal.innerHTML = '<button class="hidden">x</button><div id="bookmarks-list"></div>';
    document.body.appendChild(modal);
    const list = modal.querySelector('#bookmarks-list');

    const evilMessageId = '"><img src=x onerror="globalThis.__pwned=1">';
    const evilBookmarkId = 'a"][data-x="b';
    try {
        WebSocketManager.handleDispatch('MESSAGE_BOOKMARK_ADD', {
            bookmark_id: evilBookmarkId,
            message_id: evilMessageId,
            message_content: 'hello',
        });

        assert.equal(list.querySelector('img'), null,
            'message_id must not be able to inject an element');
        assert.equal(list.querySelectorAll('.feature-list-item').length, 1,
            'one bookmark row must still render');
        const button = list.querySelector('.feature-item-remove');
        assert.ok(button, 'the remove button is rendered');
        // The attribute value is HTML-decoded by the parser, so the original
        // id round-trips into dataset while the markup stays inert.
        assert.equal(button.getAttribute('data-bookmark-msg-id'), evilMessageId);
        assert.equal(button.closest('.feature-list-item').dataset.bookmarkId, evilBookmarkId);
    } finally {
        modal.remove();
    }
});

test('a DISPATCH frame with a missing payload does not throw', () => {
    assert.doesNotThrow(() => {
        WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'READY', d: null });
    });
    // With the guard the handler sees `{}` and simply has no session/user to
    // install; without it the `data.session_id` deref threw.
    assert.equal(WebSocketManager.sessionId, undefined);
});
