/**
 * Usability regression: the icon-only delivery-status ticks on own DM/message
 * rows (sent / delivered / read) must expose an accessible name. Before the
 * fix only the `read` tick had an aria-label; `sent` and `delivered` ticks were
 * unlabeled icon-only buttons, so a screen-reader user could not tell how far
 * their message had progressed.
 *
 * Assertions are scalar/boolean only (no happy-dom DOM deep-diff).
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
globalThis.formatTimestamp = () => '12:00';
globalThis.getAvatarInitials = (n) => String(n || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = () => {};
window.setupMessageEventHandlers = () => {};

await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
globalThis.MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;

const CHANNEL = 'delivery-a11y-chan';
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

function ownMessage(id, extra = {}) {
    return {
        id,
        channel_id: CHANNEL,
        author_id: 'me',
        author_username: 'me',
        content: 'hello',
        created_at: Date.now(),
        ...extra,
    };
}

const labelOf = (el) => el?.getAttribute('aria-label') || '';

test('rendered sent and delivered status ticks expose distinct accessible labels', () => {
    const sent = ownMessage('s1');
    const delivered = ownMessage('s2', { delivery_count: 2 });
    state.messages[CHANNEL] = [sent, delivered];

    const sentRow = MessageRenderer.createMessageElement(sent, state.messages[CHANNEL], 0, {});
    const deliveredRow = MessageRenderer.createMessageElement(delivered, state.messages[CHANNEL], 1, {});

    const sentIcon = sentRow.querySelector('.status-icon');
    const deliveredIcon = deliveredRow.querySelector('.status-icon');

    assert.ok(sentIcon !== null, 'sent status tick renders');
    assert.ok(deliveredIcon !== null, 'delivered status tick renders');

    const sentLabel = labelOf(sentIcon);
    const deliveredLabel = labelOf(deliveredIcon);

    assert.ok(sentLabel.length > 0, 'sent tick has an accessible label');
    assert.ok(deliveredLabel.length > 0, 'delivered tick has an accessible label');
    assert.ok(/sent/i.test(sentLabel), 'sent label announces "Sent"');
    assert.ok(/delivered/i.test(deliveredLabel), 'delivered label announces "Delivered"');
    assert.ok(sentLabel !== deliveredLabel, 'sent and delivered are distinguishable to assistive tech');
});

test('live status update keeps an accessible label on sent/delivered ticks', () => {
    const msg = ownMessage('u1');
    state.messages[CHANNEL] = [msg];
    const row = MessageRenderer.createMessageElement(msg, state.messages[CHANNEL], 0, {});
    document.body.appendChild(row);

    // sent -> delivered
    MessageUI.updateMessageStatusInDOM('u1', ownMessage('u1', { delivery_count: 3 }));
    const afterDelivered = labelOf(row.querySelector('.status-icon'));
    assert.ok(afterDelivered.length > 0, 'delivered tick keeps an accessible label after live update');
    assert.ok(/delivered/i.test(afterDelivered), 'live-updated label announces "Delivered"');

    // delivered -> sent (regression: receipts can reset)
    MessageUI.updateMessageStatusInDOM('u1', ownMessage('u1'));
    const afterSent = labelOf(row.querySelector('.status-icon'));
    assert.ok(afterSent.length > 0, 'sent tick keeps an accessible label after live update');
    assert.ok(/sent/i.test(afterSent), 'live-updated label announces "Sent"');

    row.remove();
});
