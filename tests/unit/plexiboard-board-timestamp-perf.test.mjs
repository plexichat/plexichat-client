// Regression suite for the PlexiBoard home grouping hot path.
//
// `groupBoards()` used to parse every board's `updatedAt` inside the recent
// sort comparator. For n boards that is O(n log n) Date.parse calls (two per
// comparison) on every home render, including every search keystroke and every
// gateway refresh. The fix (a) decorates each board with its parsed stamp once
// per call and (b) memoizes the pure timestamp parse in a bounded LRU.
//
// This file pins four properties:
//   1. identical output to the old inline derivation (no behaviour change),
//   2. O(n) parses on a cold grouping and zero parses on a warm re-group,
//      with a before/after wall-clock diagnostic at a realistic board count,
//   3. a bounded LRU with no stale values after a board timestamp changes,
//   4. the server-provided title escaping guard is still intact.
// Parse counts are deterministic assertions; timings are diagnostics only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    BOARD_TIMESTAMP_CACHE_CAP,
    boardTimestamp,
    boardTimestampCache,
    boardTimestampStats,
    clearBoardTimestampCache,
    groupBoards,
    normalizeBoard,
    renderBoardCard,
} = await import('../../src/js/suite/apps/plexiboard/boards.js');

// Oracle: the exact pre-fix derivation kept here so parity is checked against
// the real old behaviour, not against a simplified reimplementation.
function legacyTimestamp(value) {
    if (value === null || value === undefined || value === '') return 0;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
}
function legacyGroupBoards(boards = []) {
    const normalized = (Array.isArray(boards) ? boards : [])
        .map(normalizeBoard)
        .filter(Boolean);
    const recent = [...normalized].sort(
        (a, b) => legacyTimestamp(b.updatedAt) - legacyTimestamp(a.updatedAt),
    );
    return {
        recent,
        pinned: normalized.filter((board) => board.pinned),
        shared: normalized.filter((board) => board.shared),
    };
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

// Deterministic pseudo-random order so the sort cannot hit TimSort's O(n)
// "already one descending run" fast path (which would hide the old cost).
function shuffledBoards(n) {
    const boards = [];
    let seed = 123456789;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < n; i += 1) {
        boards.push({
            id: i,
            title: 'Board ' + i,
            updated_at: new Date(1700000000000 + Math.floor(rand() * 1e10)).toISOString(),
            pinned: i % 17 === 0,
            shared_with: i % 11 === 0 ? ['u2'] : [],
        });
    }
    return boards;
}

function countParseCalls(fn) {
    const realParse = Date.parse;
    let calls = 0;
    Date.parse = function counted(...args) {
        calls += 1;
        return realParse.apply(this, args);
    };
    try {
        const result = fn();
        return { result, calls };
    } finally {
        Date.parse = realParse;
    }
}

test.beforeEach(() => {
    clearBoardTimestampCache();
});

test('boardTimestamp output is identical to the legacy parser for every input shape', () => {
    const values = [
        null, undefined, '', 0, 1, 1500, -4, NaN, Infinity,
        '750', '0', 'not-a-date', '2026-01-01T00:00:00Z',
        { valueOf: () => 42 },
    ];
    for (const value of values) {
        assert.equal(boardTimestamp(value), legacyTimestamp(value),
            'parse result unchanged for ' + String(value));
    }
});

test('groupBoards output is identical to the old inline derivation', () => {
    const mixed = [
        { id: 1, updated_at: 3000, pinned: true, shared_with: ['u2'] },
        { id: 2, updated_at: '1000', scope: 'server' },
        { id: 3, updated_at: '2026-01-01T00:00:00Z', is_shared: true },
        { id: 4, updated_at: 'not-a-date' },
        { id: 5, updated_at: null, pinned: true },
        { title: 'no id' },
    ];
    assert.deepEqual(plain(groupBoards(mixed)), plain(legacyGroupBoards(mixed)));
    const groups = groupBoards(mixed);
    assert.deepEqual(groups.recent.map((b) => b.id), [3, 1, 2, 4, 5],
        'newest-first ordering preserved, including ISO and invalid dates');
    assert.deepEqual(groups.pinned.map((b) => b.id), [1, 5]);
    assert.deepEqual(groups.shared.map((b) => b.id), [1, 3]);
});

test('a cold grouping parses each board once, not once per comparison', (t) => {
    const n = 4000;
    const boards = shuffledBoards(n);
    clearBoardTimestampCache();

    const { result, calls } = countParseCalls(() => groupBoards(boards));
    assert.equal(result.recent.length, n);
    assert.equal(calls, n,
        'exactly one parse per board; the old comparator needed ~2*n*log2(n)');

    // What the same grouping cost before the fix (no memo, parse in comparator).
    const beforeParses = countParseCalls(() => legacyGroupBoards(boards)).calls;
    t.diagnostic(`n=${n}: before ${beforeParses} Date.parse calls, after ${calls} ` +
        `(~${(beforeParses / calls).toFixed(1)}x fewer)`);
    assert.ok(beforeParses > calls * 4, 'the old path did materially more parsing');
});

test('before/after: grouping a large list is linear, not quadratic in parses', (t) => {
    const n = 2000;
    const boards = shuffledBoards(n);
    const reads = 30;

    clearBoardTimestampCache();
    const beforeStart = process.hrtime.bigint();
    const beforeParses = countParseCalls(() => {
        for (let i = 0; i < reads; i += 1) legacyGroupBoards(boards);
    });
    const beforeMs = Number(process.hrtime.bigint() - beforeStart) / 1e6;

    clearBoardTimestampCache();
    const { calls: coldCalls } = countParseCalls(() => groupBoards(boards));
    const afterStart = process.hrtime.bigint();
    const afterParses = countParseCalls(() => {
        for (let i = 0; i < reads; i += 1) groupBoards(boards);
    });
    const afterTotalMs = Number(process.hrtime.bigint() - afterStart) / 1e6;

    t.diagnostic(`before ${beforeMs.toFixed(1)}ms / ${beforeParses.calls} parses vs after ` +
        `${afterTotalMs.toFixed(1)}ms / ${afterParses.calls} parses over ${reads} groupings of ${n} boards`);
    assert.equal(coldCalls, n, 'cold pass parses once per element');
    // n > cache cap here, so repeated passes still parse once per element —
    // but that is O(n), never the old O(n log n) per comparison.
    assert.equal(afterParses.calls, reads * n,
        'each pass parses at most once per element (no per-comparison parsing)');
    assert.ok(beforeParses.calls > afterParses.calls * 8,
        `old path did ~${(beforeParses.calls / afterParses.calls).toFixed(1)}x more parsing`);
    assert.ok(afterTotalMs < beforeMs,
        `decorated grouping (${afterTotalMs.toFixed(1)}ms) should beat reparsing (${beforeMs.toFixed(1)}ms)`);
});

test('a small repeated list becomes a pure cache hit after the first grouping', (t) => {
    const boards = shuffledBoards(40); // comfortably inside BOARD_TIMESTAMP_CACHE_CAP
    clearBoardTimestampCache();

    const first = countParseCalls(() => groupBoards(boards));
    const repeated = countParseCalls(() => {
        for (let i = 0; i < 50; i += 1) groupBoards(boards);
    });

    t.diagnostic(`first pass ${first.calls} parses, 50 warm passes ${repeated.calls} parses`);
    assert.equal(first.calls, boards.length, 'one parse per board on the cold pass');
    assert.equal(repeated.calls, 0, 'no reparsing while the working set fits the bounded cache');
    assert.ok(boardTimestampStats.hits > 0, 'the memo served the warm re-groupings');
});

test('the parse memo is bounded, LRU, and never returns a stale epoch', () => {
    clearBoardTimestampCache();
    const cap = BOARD_TIMESTAMP_CACHE_CAP;
    for (let i = 0; i < cap + 25; i += 1) {
        boardTimestamp(new Date(1700000000000 + i * 1000).toISOString());
    }
    assert.equal(boardTimestampCache.size, cap, 'entry cap enforced');
    assert.ok(boardTimestampStats.evictions > 0, 'least-recently-used entries evicted');

    // A changed board timestamp is a different primitive key, so the very next
    // grouping sees it immediately — no generation/invalidation needed.
    const boards = [
        { id: 'a', updated_at: '2026-01-01T00:00:00Z' },
        { id: 'b', updated_at: '2026-06-01T00:00:00Z' },
    ];
    assert.deepEqual(groupBoards(boards).recent.map((b) => b.id), ['b', 'a']);
    boards[0].updated_at = '2027-01-01T00:00:00Z';
    assert.deepEqual(groupBoards(boards).recent.map((b) => b.id), ['a', 'b'],
        'an in-place timestamp edit is visible on the next call');

    // Numeric and string keys cannot collide, and a scalar parse is exact.
    assert.equal(boardTimestamp('750'), 750);
    assert.equal(boardTimestamp(750), 750);
    assert.equal(boardTimestamp('not-a-date'), 0);
});

test('object inputs bypass the memo and the title escaping guard is intact', () => {
    clearBoardTimestampCache();
    const before = boardTimestampCache.size;
    boardTimestamp({ valueOf: () => 99 });
    assert.equal(boardTimestampCache.size, before, 'non-primitive inputs are never cached');

    const hostile = '<img src=x onerror="window.__xss=1">';
    const card = renderBoardCard(normalizeBoard({ id: 'x', title: hostile }));
    assert.equal(card.querySelector('img'), null, 'no element injected from the title');
    assert.equal(window.__xss, undefined, 'no script executed');
    assert.ok(card.textContent.includes(hostile), 'the title is rendered as inert text');
});


// PERF-ZA35: board meta-date formatting is memoized across home re-renders.
// Scalar assertions only: count toLocaleDateString() calls and cache stats.
test('boardMetaLine reuses a bounded cached date across repeated renders', async () => {
    const mod = await import('../../src/js/suite/apps/plexiboard/boards.js');
    const {
        BOARD_META_DATE_CACHE_CAP,
        boardMetaDateCache,
        boardMetaDateStats,
        clearBoardMetaDateCache,
        boardMetaLine,
    } = mod;

    clearBoardTimestampCache();
    clearBoardMetaDateCache();
    const board = normalizeBoard({
        id: 'b1',
        title: 'Board 1',
        updated_at: '2026-01-15T00:00:00Z',
        scope: 'server',
    });

    const realToLocaleDateString = Date.prototype.toLocaleDateString;
    let formatCalls = 0;
    Date.prototype.toLocaleDateString = function countedDate(...args) {
        formatCalls += 1;
        return realToLocaleDateString.apply(this, args);
    };
    try {
        const first = boardMetaLine(board);
        assert.equal(formatCalls, 1, 'cold board meta formats the date once');
        for (let i = 0; i < 200; i += 1) {
            assert.equal(boardMetaLine(board), first, 'output is stable across re-renders');
        }
        assert.equal(formatCalls, 1, 'unchanged board formats zero extra times on 200 re-renders');
        assert.equal(boardMetaDateStats.misses, 1, 'exactly one cold computation');
        assert.equal(boardMetaDateStats.hits, 200, 'all warm re-renders are cache hits');

        // Distinct timestamps are computed exactly once each and the cache
        // never exceeds its bound, no matter how many boards are rendered.
        clearBoardMetaDateCache();
        formatCalls = 0;
        const base = 1700000000000;
        const distinct = BOARD_META_DATE_CACHE_CAP * 3;
        for (let i = 0; i < distinct; i += 1) {
            boardMetaLine(normalizeBoard({ id: 'x' + i, updated_at: base + i * 86400000 }));
        }
        assert.equal(formatCalls, distinct, 'each distinct timestamp formats exactly once');
        assert.equal(boardMetaDateCache.size, BOARD_META_DATE_CACHE_CAP, 'cache fills exactly to cap');
        assert.ok(boardMetaDateCache.size <= BOARD_META_DATE_CACHE_CAP, 'date cache is bounded');
        assert.ok(boardMetaDateStats.evictions > 0, 'LRU evicts at the bound');

        // A changed timestamp is a new key: the new date is visible immediately.
        clearBoardMetaDateCache();
        const a = boardMetaLine({ ...board, updatedAt: 1700000000000 });
        const b = boardMetaLine({ ...board, updatedAt: 1700086400000 });
        assert.notEqual(a, b, 'changed timestamp yields the new formatted date');
    } finally {
        Date.prototype.toLocaleDateString = realToLocaleDateString;
        clearBoardMetaDateCache();
    }
});
