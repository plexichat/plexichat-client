// Message timestamps used to expose only a relative ("5m ago") or time-of-day
// (HH:MM) label, with no way to recover the exact date: the label is computed
// once per render (so it goes stale while the view stays open), and the row's
// accessible name repeated the HH:MM-only form, so messages from different
// days were indistinguishable to screen-reader users. The fix gives every
// timestamp surface an absolute date+time title and uses that form in the
// row's accessible name. Scalar attribute/text assertions only; no DOM
// deep-diffing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { formatTimestamp as realFormatTimestamp } from '../../src/js/ui/format.js';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = window.MessageRenderer;

const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeHtml;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeHtml;
window.loadAvatarByUserId = () => {};

const CHANNEL = 'chan-timestamp';
const BASE = 1_700_000_000_000; // 2023-11-14T22:13:20Z

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    lastRead: {},
    messagingSettings: { read_receipts_enabled: true, compact_messages_enabled: true },
};
globalThis.AppState = state;
window.AppState = state;

function message(id, offset = 0, extra = {}) {
    return {
        id,
        channel_id: CHANNEL,
        author_id: 'user-2',
        author_username: 'ana',
        content: `body ${id}`,
        created_at: BASE + offset,
        ...extra,
    };
}

function renderRow(msg, messages = [msg], index = 0) {
    state.messages[CHANNEL] = messages;
    return MessageRenderer.createMessageElement(msg, messages, index, {});
}

test('full message timestamp exposes the absolute date and time as a title', () => {
    const row = renderRow(message('abs1'));
    const stamp = row.querySelector('.message-timestamp');
    assert.ok(stamp, 'header timestamp rendered');
    const title = stamp.getAttribute('title');
    assert.ok(title, 'timestamp has a title tooltip');
    assert.match(title, /2023/, 'title carries the calendar year');
    assert.match(title, /\d{1,2}[.:]\d{2}/, 'title carries the clock time');
    assert.notEqual(title, stamp.textContent, 'title is not the relative/short visible label');
});

test('grouped rows expose the absolute date on the hover timestamp too', () => {
    const messages = [message('grp1', 0), message('grp2', 1_000)];
    const first = renderRow(messages[0], messages, 0);
    const second = renderRow(messages[1], messages, 1);
    assert.ok(first.querySelector('.message-timestamp'), 'group leader keeps the header timestamp');
    const hover = second.querySelector('.message-hover-timestamp');
    assert.ok(hover, 'grouped row renders the hover timestamp');
    assert.equal(
        hover.getAttribute('title'),
        first.querySelector('.message-timestamp').getAttribute('title'),
        'both rows of one group name the same instant',
    );
});

test('the accessible row name carries the date, not only HH:MM', () => {
    const row = renderRow(message('a11y1'));
    const label = row.getAttribute('aria-label') || '';
    assert.match(label, /ana/, 'author stays in the name');
    assert.match(label, /2023/, 'date is in the accessible name');
    assert.doesNotMatch(label, /^ana, 12:00/, 'the short time-only form no longer stands alone');
});

test('system-event timestamps expose the absolute date too', () => {
    const row = renderRow(message('sys1', 0, {
        author_id: '0',
        metadata: { system: true, event_type: 'user_added' },
        content: 'Ada joined the conversation',
    }));
    const stamp = row.querySelector('.message-system-time');
    assert.ok(stamp, 'system timestamp rendered');
    assert.match(stamp.getAttribute('title') || '', /2023/);
});

test('an unparseable timestamp omits the title instead of an empty tooltip', () => {
    // Exercise the real formatter here: the stub above never throws, so it
    // could not catch the visible label aborting the row render when the
    // timestamp is malformed (Intl#format throws on an invalid Date).
    globalThis.formatTimestamp = realFormatTimestamp;
    try {
        const row = renderRow(message('bad1', 0, { created_at: 'not-a-date' }));
        const stamp = row.querySelector('.message-timestamp');
        assert.ok(stamp, 'row still renders');
        assert.equal(stamp.hasAttribute('title'), false);
        assert.equal(stamp.textContent, '', 'no visible label for an unparseable instant');
    } finally {
        globalThis.formatTimestamp = () => '12:00';
    }
});
