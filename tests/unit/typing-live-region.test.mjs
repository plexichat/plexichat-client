/**
 * A11y regression: the "X is typing" status was written into the DOM silently,
 * so screen-reader users never learned that someone started or stopped typing.
 * The typing indicator now mirrors its localizable status copy into a
 * persistent, visually-hidden polite live region. Assertions are scalar /
 * boolean only (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;
window.updateTypingIndicator = () => window.MessageUI.updateTypingIndicator();

const state = {
    currentUser: { id: 'me' },
    currentChannel: { id: 'chan-a' },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
};
globalThis.AppState = state;
window.AppState = state;

function setup() {
    document.body.innerHTML = '<div id="message-input-container"></div>';
    state.currentChannel = { id: 'chan-a' };
    state.typingUsers = {};
    MessageUI.updateTypingIndicator();
}

function liveRegion() {
    return document.getElementById('typing-live-region');
}

test('typing status is mirrored into a persistent polite live region', () => {
    setup();
    state.typingUsers['chan-a'] = { u1: { username: 'Alice' } };
    window.updateTypingIndicator();

    const region = liveRegion();
    assert.ok(region, 'live region exists');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden, no restyle');
    assert.equal(region.textContent.indexOf('Alice') !== -1, true);
    assert.equal(region.textContent.indexOf('is typing') !== -1, true);

    // The visible indicator is untouched (no styling/behaviour regression).
    const visible = document.querySelector('.typing-indicator');
    assert.ok(visible, 'visible indicator still rendered');
    assert.equal(visible.textContent.indexOf('Alice') !== -1, true);
});

test('live region tracks typist changes and dedupes identical packets', () => {
    setup();
    state.typingUsers['chan-a'] = { u1: { username: 'Alice' } };
    window.updateTypingIndicator();
    const region = liveRegion();
    const first = region.textContent;

    window.updateTypingIndicator();
    assert.equal(region.textContent, first, 'repeat render does not change the announcement');

    state.typingUsers['chan-a'] = { u1: { username: 'Alice' }, u2: { username: 'Bob' } };
    window.updateTypingIndicator();
    assert.equal(region.textContent.indexOf('Bob') !== -1, true, 'new typist is announced');
});

test('account switch clears the typing live region (no cross-account leakage)', () => {
    setup();
    state.typingUsers['chan-a'] = { u1: { username: 'Alice' } };
    window.updateTypingIndicator();
    assert.equal(liveRegion().textContent.indexOf('Alice') !== -1, true);

    MessageState.clearAllTypingState();

    assert.equal(liveRegion().textContent === '', true, 'previous account typist cleared on switch');
    assert.equal(document.querySelector('.typing-indicator') === null, true, 'visible indicator also cleared');
});
