/**
 * Perf regression: the read-receipt display-name string built on the message
 * render path (`(read_by || []).map(r => r.username || r.id).join(', ')`) is
 * derived once per (message id, read_by version), not once per own-message row
 * per repaint. read_by is a server-controlled ReaderInfo[] that can grow large;
 * the inline walk made a repaint of hundreds of rows O(rows * readers) even
 * though only one message's receipts changed.
 *
 * Counter-based assertions only -- happy-dom deep-diff of whole DOM trees
 * OOMs in this workspace.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    READER_SIGNATURE_MAX,
    aggregateReaderNames,
    getReaderNames,
    getReaderNamesStats,
    resetReaderNamesStats,
    invalidateReaderSignature,
    clearReaderSignatureCache,
} from '../../src/js/modules/messages/reader-signature.js';

// --- DOM environment (mirrors reader-signature-memo.test.mjs) ---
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

const CHANNEL = 'reader-names-chan';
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

function readerObjects(n) {
    return Array.from({ length: n }, (_, i) => ({ id: `reader-${i}`, username: `Reader ${i}` }));
}
function inlineNames(readBy) {
    return (readBy || []).map(r => r.username || r.id).join(', ');
}

test('aggregateReaderNames is byte-identical to the old inline expression', () => {
    assert.ok(aggregateReaderNames(undefined) === '');
    assert.ok(aggregateReaderNames([]) === '');
    const readers = readerObjects(3);
    assert.ok(aggregateReaderNames(readers) === inlineNames(readers));
    // Legacy shapes: bare strings and objects without a username still fall
    // back to the id the same way the inline expression did.
    const legacy = ['a', 'b', { id: 'x' }, { id: 'y', username: 'Why' }];
    assert.ok(aggregateReaderNames(legacy) === inlineNames(legacy));
    // Null entries no longer throw; valid entries still map to their id.
    assert.ok(aggregateReaderNames([null, { id: 'z' }]) === ', z');
});

test('BEFORE vs AFTER: inline map walks 200x, memo walks once', () => {
    const readBy = readerObjects(40);
    let inlineMapCalls = 0;
    const trackedForInline = readBy.slice();
    trackedForInline.map = (...args) => {
        inlineMapCalls += 1;
        return Array.prototype.map.apply(trackedForInline, args);
    };
    const beforeValue = inlineNames(trackedForInline);
    for (let i = 0; i < 199; i += 1) inlineNames(trackedForInline);
    assert.ok(inlineMapCalls === 200, 'inline path walks the array on every call');

    clearReaderSignatureCache();
    resetReaderNamesStats();
    let memoMapCalls = 0;
    const trackedForMemo = readBy.slice();
    trackedForMemo.map = (...args) => {
        memoMapCalls += 1;
        return Array.prototype.map.apply(trackedForMemo, args);
    };
    const message = { id: 'm-1', read_by: trackedForMemo };
    const afterValue = getReaderNames(message);
    for (let i = 0; i < 199; i += 1) {
        assert.ok(getReaderNames(message) === afterValue);
    }
    assert.ok(memoMapCalls === 1, 'memo walks the array exactly once across 200 reads');
    assert.ok(getReaderNamesStats().computations === 1);
    assert.ok(afterValue === beforeValue, 'memo output is byte-identical to the inline expression');
    assert.ok(memoMapCalls < inlineMapCalls, 'memoized path does strictly less work');
});

test('memo keys by message id and never mixes two messages', () => {
    clearReaderSignatureCache();
    const a = { id: 'a', read_by: readerObjects(2) };
    const b = { id: 'b', read_by: readerObjects(3) };
    assert.ok(getReaderNames(a) === 'Reader 0, Reader 1');
    assert.ok(getReaderNames(b) === 'Reader 0, Reader 1, Reader 2');
    assert.ok(getReaderNames(a) === 'Reader 0, Reader 1', 'a stays cached after b is read');
});

test('in-place push invalidates the names before a repaint', () => {
    clearReaderSignatureCache();
    const message = { id: 'm-2', read_by: readerObjects(2) };
    assert.ok(getReaderNames(message) === 'Reader 0, Reader 1');
    // Mirrors handleMessageAck: push in place, then invalidate both derivations.
    message.read_by.push({ id: 'reader-2', username: 'Reader 2' });
    invalidateReaderSignature(message.id);
    assert.ok(getReaderNames(message) === 'Reader 0, Reader 1, Reader 2');
});

test('same-length in-place edit is safe once invalidated', () => {
    clearReaderSignatureCache();
    const message = { id: 'm-3', read_by: [{ id: 'x', username: 'Ex' }, { id: 'y', username: 'Why' }] };
    assert.ok(getReaderNames(message) === 'Ex, Why');
    message.read_by[0] = { id: 'z', username: 'Zed' }; // same array, same length
    invalidateReaderSignature(message.id);
    assert.ok(getReaderNames(message) === 'Zed, Why');
});

test('render path derives reader names once per message across repeated repaints', () => {
    clearReaderSignatureCache();
    resetReaderNamesStats();
    const message = {
        id: 'render-1',
        channel_id: CHANNEL,
        author_id: 'me',
        author_username: 'me',
        content: 'hello',
        created_at: Date.now(),
        read_by: readerObjects(8),
        read_count: 8,
    };
    const expected = inlineNames(message.read_by);
    const firstHtml = window.MessageRenderer.createMessageHTML(message, false, null);
    assert.ok(firstHtml.includes(`Read by: ${expected}`), 'escaped reader names appear in the status tick');
    for (let i = 0; i < 49; i += 1) {
        const html = window.MessageRenderer.createMessageHTML(message, false, null);
        assert.ok(html === firstHtml, 'rendered markup stays identical across repaints');
    }
    assert.ok(getReaderNamesStats().computations === 1, 'one derivation across 50 renders');

    // A new reader on an existing row refreshes both the signature and names.
    message.read_by.push({ id: 'reader-8', username: 'Reader 8' });
    invalidateReaderSignature(message.id);
    const refreshed = window.MessageRenderer.createMessageHTML(message, false, null);
    assert.ok(refreshed.includes(`Read by: ${inlineNames(message.read_by)}`), 'new reader appears after invalidation');
    assert.ok(getReaderNamesStats().computations === 2);
});

test('ack path (updateMessageStatusInDOM) reuses the same memo', () => {
    clearReaderSignatureCache();
    resetReaderNamesStats();
    document.body.innerHTML = '';
    const row = document.createElement('div');
    row.setAttribute('data-message-id', 'ack-1');
    const tick = document.createElement('button');
    tick.className = 'status-icon';
    row.appendChild(tick);
    document.body.appendChild(row);

    const message = {
        id: 'ack-1',
        channel_id: CHANNEL,
        author_id: 'me',
        read_by: readerObjects(6),
        read_count: 6,
    };
    MessageUI.updateMessageStatusInDOM('ack-1', message);
    assert.ok(tick.className.includes('read'), 'tick switches to the read state');
    assert.ok(tick.title === `Read by: ${inlineNames(message.read_by)}`, 'title carries reader names');
    const firstAria = tick.getAttribute('aria-label');
    MessageUI.updateMessageStatusInDOM('ack-1', message);
    assert.ok(tick.getAttribute('aria-label') === firstAria, 'aria-label stays stable');
    assert.ok(getReaderNamesStats().computations === 1, 'ack path derives names once');
});

test('names cache is bounded by READER_SIGNATURE_MAX', () => {
    clearReaderSignatureCache();
    for (let i = 0; i < READER_SIGNATURE_MAX + 50; i += 1) {
        getReaderNames({ id: `bound-${i}`, read_by: [{ id: String(i), username: `U${i}` }] });
    }
    assert.ok(getReaderNamesStats().size === READER_SIGNATURE_MAX);
    assert.ok(getReaderNamesStats().size <= READER_SIGNATURE_MAX);
});
