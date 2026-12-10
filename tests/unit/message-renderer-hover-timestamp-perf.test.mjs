// Scalar perf regression: the compact-row hover timestamp must be formatted
// only for rows that render it.
//
// createMessageHTML() used to build hoverTimestampHtml eagerly for every
// row: one formatTimestamp(created_at, true) call -- plus a
// timestampTitleAttr()/formatAbsoluteTimestamp() Intl format -- whose
// string was then discarded on every full (non-compact) row, i.e. every
// group leader and every row when grouping is disabled/alternating authors
// make grouping impossible. Full rows already pay one formatTimestamp for
// the header label, so the eager hover build doubled timestamp formatting
// work on that class of rows. It is now built only when actuallyCompact.
//
// Asserted with a counting formatTimestamp stub: call counts and which
// label shape each row kind emits. No DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {};

let formatCalls = [];
globalThis.formatTimestamp = (ts, short) => {
    formatCalls.push({ ts, short: !!short });
    return short ? 'SHORTLABEL' : 'FULLLABEL';
};
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(0 0% 50%)';
globalThis.AppState = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: 'chan-1' },
    messages: { 'chan-1': [] },
    messagingSettings: { read_receipts_enabled: true },
};

const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');

const msg = (id) => ({
    id, channel_id: 'chan-1', author_id: 'user-2', author_username: 'ana',
    content: 'hello', created_at: 1718452800000,
});

test.beforeEach(() => { formatCalls = []; });

test('full rows format the timestamp once (header), not twice (eager hover)', () => {
    const html = MessageRenderer.createMessageHTML(msg('f1'), false);
    assert.equal(formatCalls.length, 1, `full row must format once, got ${formatCalls.length}`);
    assert.equal(formatCalls[0].short, false, 'the surviving call is the full header label');
    assert.match(html, /FULLLABEL/, 'full row shows the header label');
    assert.doesNotMatch(html, /SHORTLABEL/, 'full row does not emit the compact hover label');
    assert.doesNotMatch(html, /message-gutter-compact/, 'full row has no compact gutter');
});

test('compact rows format the timestamp once (hover) and emit it', () => {
    const html = MessageRenderer.createMessageHTML(msg('c1'), true);
    assert.equal(formatCalls.length, 1, `compact row must format once, got ${formatCalls.length}`);
    assert.equal(formatCalls[0].short, true, 'the surviving call is the compact hover label');
    assert.match(html, /SHORTLABEL/, 'compact row shows the hover label');
    assert.match(html, /message-gutter-compact/, 'compact row keeps its gutter');
});

test('a mixed render pass formats exactly one timestamp per row', () => {
    for (let i = 0; i < 100; i += 1) MessageRenderer.createMessageHTML(msg(`f${i}`), false);
    for (let i = 0; i < 100; i += 1) MessageRenderer.createMessageHTML(msg(`c${i}`), true);
    assert.equal(formatCalls.length, 200,
        `200 rows must cost 200 formatTimestamp calls, got ${formatCalls.length} (eager hover build was 300)`);
    assert.equal(formatCalls.filter((c) => c.short).length, 100, 'short shape only for compact rows');
    assert.equal(formatCalls.filter((c) => !c.short).length, 100, 'full shape only for full rows');
});
