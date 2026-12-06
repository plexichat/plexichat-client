// Message grouping (compact continuation rows): a group may only continue
// from an ordinary message. Replies, service events and tombstones paint their
// own author header, so the row after them must start a fresh group instead of
// collapsing under a header that belongs to a reply/system/deleted row.
// Scalar boolean/class assertions only; no DOM deep-diffing.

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
globalThis.getAvatarInitials = () => 'A';
globalThis.getAvatarColor = () => 'hsl(0 0% 50%)';
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = () => {};
window.setupMessageEventHandlers = () => {};

await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
const MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;

const CHANNEL = 'grouping-chan';
const state = {
    currentUser: { id: 'me' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    lastRead: {},
    messagingSettings: {},
};
globalThis.AppState = state;
window.AppState = state;

const BASE = 1_700_000_000_000;
const msg = (id, offset, extra = {}) => ({
    id,
    channel_id: CHANNEL,
    author_id: 'user-2',
    author_username: 'ana',
    content: `body ${id}`,
    created_at: BASE + offset,
    ...extra,
});

function compactFlags(messages) {
    state.messages[CHANNEL] = messages;
    return messages.map((_, i) => MessageUI._shouldCompactAt(messages, i));
}

test('ordinary same-author messages still group', () => {
    const messages = [msg('p1', 0), msg('p2', 1_000), msg('p3', 2_000)];
    assert.deepEqual(compactFlags(messages), [false, true, true]);
});

test('a reply ends the group: the next same-author message is not compact', () => {
    const messages = [msg('r1', 0), msg('r2', 1_000, { reply_to_id: 'r1' }), msg('r3', 2_000)];
    assert.deepEqual(compactFlags(messages), [false, false, false],
        'a compact row under a reply would hide its header inside the reply block');
});

test('a tombstone ends the group: the next same-author message is not compact', () => {
    const messages = [msg('d1', 0), msg('d2', 1_000, { deleted: true }), msg('d3', 2_000)];
    assert.deepEqual(compactFlags(messages), [false, false, false],
        'a compact row under a tombstone would read as part of the deleted message');
});

test('a system event ends the group even when the author id matches', () => {
    const messages = [
        msg('s1', 0),
        msg('s2', 1_000, { metadata: { system: true, event_type: 'user_added' } }),
        msg('s3', 2_000),
    ];
    assert.deepEqual(compactFlags(messages), [false, false, false]);
});

test('both render paths agree on the compact flag around a reply', () => {
    const messages = [msg('a1', 0), msg('a2', 1_000, { reply_to_id: 'a1' }), msg('a3', 2_000)];
    state.messages[CHANNEL] = messages;
    for (let i = 0; i < messages.length; i += 1) {
        const row = MessageRenderer.createMessageElement(messages[i], messages, i, {});
        assert.equal(
            row.classList.contains('message-compact'),
            MessageUI._shouldCompactAt(messages, i),
            `renderer and MessageUI disagree at index ${i}`,
        );
    }
});
