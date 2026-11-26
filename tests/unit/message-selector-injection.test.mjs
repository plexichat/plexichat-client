// Regression: DOM lookups in the messages module interpolate untrusted message
// ids into CSS attribute selectors. A quote/bracket in a gateway-supplied id
// used to widen the selector (hitting an unrelated message row) or throw a
// SyntaxError that aborted the ack / artifact-conversion flow. Both lookup
// sites must pass the id through the canonical escapeCssSelector helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

const { escapeCssSelector } = await import(
    '../../src/js/modules/messages/message-sanitize.js'
);
await import('../../src/js/modules/messages/message-ui.js');
const { MessageActions } = await import('../../src/js/modules/messages/message-actions.js');

const CHANNEL = 'selector-injection';
globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: CHANNEL },
    currentServer: null,
    messages: { [CHANNEL]: [] },
    lastRead: {},
    messagingSettings: {},
    relationships: [],
    members: {},
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.getAvatarColor = () => '#5865f2';
window.getAvatarColor = globalThis.getAvatarColor;
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = globalThis.loadAvatarByUserId;

// The exact payload that used to widen `[data-message-id="..."]` into a
// two-element selector: `[data-message-id="x"],[data-message-id="victim"]`.
const HOSTILE_ID = 'x"],[data-message-id="victim';
const RAW_INJECTION = '"],[data-message-id="';

/**
 * Capture the selector handed to document.querySelector without relying on the
 * DOM shim's selector parser (happy-dom's CSS.escape produces strings its own
 * parser rejects). Returning null keeps the code path harmless.
 */
function captureSelector(fn) {
    const real = document.querySelector;
    let captured = null;
    document.querySelector = (selector) => { captured = selector; return null; };
    try {
        fn();
    } finally {
        document.querySelector = real;
    }
    return captured;
}

test('updateMessageStatusInDOM escapes a hostile id before the lookup', () => {
    let selector;
    assert.doesNotThrow(() => {
        selector = captureSelector(() => {
            window.MessageUI.updateMessageStatusInDOM(HOSTILE_ID, {
                read_by: [{ id: 'a', username: 'Attacker' }],
                read_count: 1,
            });
        });
    });
    assert.ok(selector, 'a lookup was performed');
    assert.doesNotMatch(selector, /"],\[data-message-id="/, 'selector was widened');
    assert.match(selector, /data-message-id="/);
});

test('updateMessageStatusInDOM still updates the row for a legitimate id', () => {
    document.body.innerHTML = '';
    const row = document.createElement('div');
    row.className = 'message';
    row.dataset.messageId = 'victim';
    row.innerHTML = '<button class="status-icon sent"><i class="ph ph-check"></i></button>';
    document.body.appendChild(row);

    window.MessageUI.updateMessageStatusInDOM('victim', {
        read_by: [{ id: 'a', username: 'Alice' }],
        read_count: 1,
    });
    const icon = row.querySelector('.status-icon');
    assert.equal(icon.className, 'status-icon read');
    assert.match(icon.title, /Alice/);
});

test('rerenderMessageElement escapes a hostile id before the lookup', () => {
    let replacementRequested = 0;
    const renderer = {
        createMessageElement() {
            replacementRequested += 1;
            return document.createElement('div');
        },
    };
    globalThis.MessageRenderer = renderer;
    window.MessageRenderer = renderer;

    let selector;
    try {
        assert.doesNotThrow(() => {
            selector = captureSelector(() => {
                MessageActions.rerenderMessageElement({ id: HOSTILE_ID }, CHANNEL);
            });
        });
    } finally {
        delete globalThis.MessageRenderer;
        delete window.MessageRenderer;
    }
    assert.ok(selector, 'a lookup was performed');
    assert.doesNotMatch(selector, /"],\[data-message-id="/, 'selector was widened');
    assert.equal(replacementRequested, 0, 'no unrelated row was replaced');
});

test('the canonical escaper neutralises the quote/bracket payload', () => {
    const escaped = escapeCssSelector(HOSTILE_ID);
    assert.ok(!escaped.includes(RAW_INJECTION), 'raw selector-breaking bytes remain');
    assert.match(escaped, /\\/, 'special characters are escaped');
});
