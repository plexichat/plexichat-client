/**
 * Perf regression: the read-receipt signature in MessageUI.messageSignature()
 * is computed once per (message id, read_by version), not once per row per
 * repaint. The inline `.map().join()` this replaced walked the whole
 * server-controlled ReaderInfo array on every presence/typing/reaction repaint.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    READER_SIGNATURE_MAX,
    aggregateReaderSignature,
    getReaderSignature,
    invalidateReaderSignature,
    getReaderSignatureStats,
    resetReaderSignatureStats,
    readerSignatureCacheSize,
    clearReaderSignatureCache,
} from '../../src/js/modules/messages/reader-signature.js';

// --- Brought-up DOM environment (mirrors message-rerender-perf.test.mjs) ---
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

const CHANNEL = 'reader-sig-chan';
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

test('aggregateReaderSignature handles ReaderInfo objects, legacy strings and empty input', () => {
    assert.equal(aggregateReaderSignature(undefined), '');
    assert.equal(aggregateReaderSignature([]), '');
    assert.equal(aggregateReaderSignature(readerObjects(3)), 'reader-0,reader-1,reader-2');
    assert.equal(aggregateReaderSignature(['a', 'b']), 'a,b');
    assert.equal(aggregateReaderSignature([{ id: 'x' }, 'y']), 'x,y');
});

test('BEFORE vs AFTER: repeated inline map walks 200x, memoized derivation walks once', () => {
    const readBy = readerObjects(40);
    // Instrument `.map` so we count real walks of the reader array.
    let inlineMapCalls = 0;
    const trackedForInline = readBy.slice();
    trackedForInline.map = (...args) => {
        inlineMapCalls += 1;
        return Array.prototype.map.apply(trackedForInline, args);
    };

    // "Before": exactly the expression that used to run on every repaint.
    const inline = () => (trackedForInline || []).map(r => String((r && r.id) ?? r)).join(',');
    const beforeValue = inline();
    for (let i = 0; i < 200; i += 1) inline();
    assert.equal(inlineMapCalls, 201, 'inline path walks the array on every call');

    // "After": the memo walks once, then returns the identical string 199 times.
    clearReaderSignatureCache();
    resetReaderSignatureStats();
    let memoMapCalls = 0;
    const trackedForMemo = readBy.slice();
    trackedForMemo.map = (...args) => {
        memoMapCalls += 1;
        return Array.prototype.map.apply(trackedForMemo, args);
    };
    const message = { id: 'm-1', read_by: trackedForMemo };
    const afterValue = getReaderSignature(message);
    for (let i = 0; i < 199; i += 1) {
        assert.equal(getReaderSignature(message), afterValue);
    }
    assert.equal(memoMapCalls, 1, 'memo walks the array exactly once across 200 reads');
    assert.equal(getReaderSignatureStats().computations, 1);
    assert.equal(afterValue, beforeValue, 'memo output is byte-identical to the inline expression');
    assert.ok(memoMapCalls < inlineMapCalls, 'memoized path does strictly less work');
});

test('memo keys by message id and never mixes two messages', () => {
    clearReaderSignatureCache();
    const a = { id: 'a', read_by: readerObjects(2) };
    const b = { id: 'b', read_by: readerObjects(3) };
    assert.equal(getReaderSignature(a), 'reader-0,reader-1');
    assert.equal(getReaderSignature(b), 'reader-0,reader-1,reader-2');
    assert.equal(readerSignatureCacheSize(), 2);
});

test('in-place push invalidates the signature before a repaint', () => {
    clearReaderSignatureCache();
    const message = { id: 'm-2', read_by: readerObjects(2) };
    assert.equal(getReaderSignature(message), 'reader-0,reader-1');
    // Mirrors handleMessageAck: mutate read_by in place, then invalidate.
    message.read_by.push({ id: 'reader-2' });
    invalidateReaderSignature(message.id);
    assert.equal(getReaderSignature(message), 'reader-0,reader-1,reader-2');
});

test('same-length in-place edit is safe once invalidated', () => {
    clearReaderSignatureCache();
    const message = { id: 'm-3', read_by: [{ id: 'x' }, { id: 'y' }] };
    assert.equal(getReaderSignature(message), 'x,y');
    message.read_by[0] = { id: 'z' }; // same array reference, same length
    invalidateReaderSignature(message.id);
    assert.equal(getReaderSignature(message), 'z,y');
});

test('cache is bounded by READER_SIGNATURE_MAX', () => {
    clearReaderSignatureCache();
    for (let i = 0; i < READER_SIGNATURE_MAX + 50; i += 1) {
        getReaderSignature({ id: `bound-${i}`, read_by: [{ id: String(i) }] });
    }
    assert.equal(readerSignatureCacheSize(), READER_SIGNATURE_MAX);
    assert.ok(getReaderSignatureStats().size <= READER_SIGNATURE_MAX);
});

test('MessageUI.messageSignature uses the memo and stays byte-identical', () => {
    clearReaderSignatureCache();
    resetReaderSignatureStats();
    const readers = readerObjects(5);
    const message = {
        id: 'wired-1',
        channel_id: CHANNEL,
        author_id: 'me',
        author_username: 'me',
        content: 'hello',
        created_at: Date.now(),
        read_by: readers,
        read_count: 5,
    };
    const expectedReaders = readers.map(r => String((r && r.id) ?? r)).join(',');
    const first = MessageUI.messageSignature(message);
    assert.ok(first.includes(expectedReaders), 'signature contains the reader string');

    for (let i = 0; i < 50; i += 1) {
        assert.equal(MessageUI.messageSignature(message), first);
    }
    assert.equal(getReaderSignatureStats().computations, 1, 'one derivation across 51 signature calls');
});
