// Regression: renderReadersList() mounted each reader as a bare, pointer-only
// <div class="reader-item" data-user-id>. It had a click handler that opened
// showMemberProfile, but no role, no tabindex and no accessible name, so a
// keyboard / screen-reader user could neither reach nor activate it.
// Scalar/boolean assertions only -- happy-dom deep-diff of whole DOM trees
// OOMs in this workspace, so we read single attributes and count callbacks.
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
globalThis.formatTimestamp = () => '12:00';
globalThis.getAvatarInitials = (n) => String(n || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = () => {};
window.setupMessageEventHandlers = () => {};

await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
globalThis.MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;

const CHANNEL = 'readers-a11y-chan';
const state = {
    currentUser: { id: 'me' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: { compact_messages_enabled: false, read_receipts_enabled: true },
    currentServer: { id: 'srv-1' },
    relationships: [],
    members: { 'srv-1': [] },
};
globalThis.AppState = state;
window.AppState = state;

const readers = [
    { id: 'u-alice', username: 'Alice' },
    { id: 'u-bob', username: 'Bob "The Builder"' },
];

function render() {
    document.body.innerHTML = '<div id="readers-list-content"></div>';
    MessageUI.renderReadersList(readers);
    return Array.from(document.querySelectorAll('#readers-list-content .reader-item'));
}

const key = (k) => new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });

test('reader items are exposed as named, focusable buttons', () => {
    const items = render();
    assert.equal(items.length === 2, true, 'both reader items rendered');
    assert.equal(items[0].getAttribute('role') === 'button', true,
        'reader item exposes role=button to assistive tech');
    assert.equal(items[0].getAttribute('tabindex') === '0', true,
        'reader item is in the tab order (tabindex=0)');
    assert.equal(items[0].tabIndex === 0, true, 'reflected tabIndex property is 0');
    assert.equal(items[0].getAttribute('aria-label') === 'View profile of Alice', true,
        'reader item carries an accessible name derived from the username');
    // Escaping bridge: the quote in Bob's name must not break out of the attr.
    assert.equal(items[1].getAttribute('aria-label') === 'View profile of Bob "The Builder"', true,
        'accessible name is properly escaped');
});

test('Enter and Space activate the focused reader item', () => {
    const items = render();
    const opened = [];
    window.showMemberProfile = (p) => opened.push(p);

    items[0].dispatchEvent(key('Enter'));
    assert.equal(opened.length === 1, true, 'Enter opened the member profile');
    assert.equal(opened[0]?.user_id === 'u-alice', true, 'correct reader was opened');

    items[1].dispatchEvent(key(' '));
    assert.equal(opened.length === 2, true, 'Space opened the member profile');
    assert.equal(opened[1]?.username === 'Bob "The Builder"', true,
        'Space opened the focused (second) reader');

    // Other keys must not activate the item.
    items[0].dispatchEvent(key('ArrowDown'));
    assert.equal(opened.length === 2, true, 'a non-activation key does nothing');
});
