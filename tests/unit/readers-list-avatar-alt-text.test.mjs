// The readers list row already names the reader twice: the role=button row
// carries aria-label "View profile of <name>" and the visible .reader-name
// span shows the same name. The avatar beside it is purely decorative, yet its
// <img> carried alt="<name>" and its initials fallback was exposed as text, so
// assistive tech could read the username three times for one reader.
// Scalar attribute assertions only -- happy-dom is never deep-diffed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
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

const CHANNEL = 'readers-avatar-alt-chan';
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

function render(readers) {
    document.body.innerHTML = '<div id="readers-list-content"></div>';
    MessageUI.renderReadersList(readers);
    return Array.from(document.querySelectorAll('#readers-list-content .reader-item'));
}

test('reader avatar image is decorative: empty alt, not the visible name again', () => {
    const items = render([
        { id: 'u-alice', username: 'Alice', avatar_url: 'https://cdn.example.test/alice.png' },
    ]);
    assert.equal(items.length, 1, 'reader item rendered');
    const img = items[0].querySelector('.reader-avatar img');
    assert.ok(img, 'avatar image rendered for a safe http(s) URL');
    assert.equal(img.getAttribute('alt'), '',
        'the row already names the reader, so the avatar alt must be empty');
});

test('reader initials fallback is hidden from the accessibility tree', () => {
    const items = render([{ id: 'u-bob', username: 'Bob' }]);
    const initials = items[0].querySelector('.reader-avatar .avatar-initials');
    assert.ok(initials, 'initials fallback rendered when there is no avatar URL');
    assert.equal(initials.getAttribute('aria-hidden'), 'true',
        'decorative initials must not be announced beside the reader name');
});

test('the reader row keeps exactly one accessible name', () => {
    const items = render([
        { id: 'u-alice', username: 'Alice', avatar_url: 'https://cdn.example.test/alice.png' },
    ]);
    assert.equal(items[0].getAttribute('aria-label'), 'View profile of Alice',
        'the row remains the single named control');
    assert.equal(items[0].querySelector('.reader-name').textContent, 'Alice',
        'the visible name stays in the row');
});
