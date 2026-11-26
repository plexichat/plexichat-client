// Perf + correctness regression for federated presence lookups in join.js.
//
// Before: updateRemoteUserPresence() did
//   [...document.querySelectorAll('.member-item')].find(...)
// The spread materialised an array of EVERY member row on every federated
// presence event (bursts fire many per second), then scanned it — O(rows)
// allocation + scan even when the target is the first row.
// After: a `for...of` walk over the live NodeList breaks at the first match,
// so a hit near the front touches only a handful of rows and allocates nothing.
//
// The iteration count is observed through a counting iterable, so before/after
// is a deterministic number of rows visited (not a timing flake).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// join.js initialises on import; stub the API it reaches during init().
globalThis.PlexiAPI = { request: async () => ({ Joins: [] }) };

const { PlexiJoin } = await import('../../src/js/join.js');

/** A minimal NodeList-like iterable that counts how many rows are pulled. */
function countingNodeList(items, counter) {
    return {
        [Symbol.iterator]() {
            let i = 0;
            return {
                next() {
                    if (i >= items.length) return { done: true, value: undefined };
                    counter.yielded += 1;
                    return { done: false, value: items[i++] };
                },
            };
        },
    };
}

function makeRow(userId, instanceId, indicator) {
    return {
        dataset: { userId, instanceId },
        querySelector(sel) {
            return sel === '.status-indicator' ? indicator : null;
        },
    };
}

// The exact OLD expression, inlined only to establish the "before" number.
function oldLookup(items, counter, wantedUser, wantedInstance) {
    return [...countingNodeList(items, counter)].find(
        (el) => el.dataset.userId === wantedUser && el.dataset.instanceId === wantedInstance
    );
}

test('presence lookup stops at the first match instead of scanning every row', () => {
    const ROWS = 500;
    const wantedUser = 'target-user';
    const wantedInstance = 'inst-abc';
    const indicator = { className: 'status-indicator offline' };
    // Target is the FIRST row; the rest never need to be touched.
    const rows = [makeRow(wantedUser, wantedInstance, indicator)];
    for (let i = 1; i < ROWS; i += 1) {
        rows.push(makeRow(`user-${i}`, `inst-${i}`, { className: 'status-indicator offline' }));
    }

    const realQuerySelectorAll = document.querySelectorAll;
    try {
        // BEFORE: spread consumes all ROWS regardless of where the match is.
        const beforeCounter = { yielded: 0 };
        const oldFound = oldLookup(rows, beforeCounter, wantedUser, wantedInstance);
        assert.ok(oldFound === rows[0], 'old lookup still finds the target');
        assert.ok(beforeCounter.yielded === ROWS,
            `old code materialised all ${ROWS} rows (got ${beforeCounter.yielded})`);

        // AFTER: real code walks the NodeList and breaks at the first row.
        const afterCounter = { yielded: 0 };
        document.querySelectorAll = (sel) => {
            assert.ok(sel === '.member-item', 'only the member rows are queried');
            return countingNodeList(rows, afterCounter);
        };
        PlexiJoin.updateRemoteUserPresence(wantedUser, wantedInstance, 'online');

        assert.ok(afterCounter.yielded === 1,
            `new code touches only the matching row (got ${afterCounter.yielded})`);
        assert.ok(beforeCounter.yielded / Math.max(1, afterCounter.yielded) >= ROWS / 2,
            `large reduction in rows visited: ${beforeCounter.yielded} -> ${afterCounter.yielded}`);
        assert.ok(indicator.className === 'status-indicator online',
            'the matching row still gets the whitelisted presence class');
    } finally {
        document.querySelectorAll = realQuerySelectorAll;
    }
});

test('hostile federated ids still match by value and update only the right row', () => {
    const hostileId = 'a"] , [b\\c';
    const indicator = { className: 'status-indicator offline' };
    const otherIndicator = { className: 'status-indicator offline' };
    const rows = [
        makeRow('someone', 'inst', otherIndicator),
        makeRow(hostileId, 'inst"\\x', indicator),
    ];
    const realQuerySelectorAll = document.querySelectorAll;
    const counter = { yielded: 0 };
    try {
        document.querySelectorAll = () => countingNodeList(rows, counter);
        // Must not throw (no attribute-selector interpolation) and must match
        // the row whose dataset equals the hostile string.
        PlexiJoin.updateRemoteUserPresence(hostileId, 'inst"\\x', 'dnd');
        assert.ok(indicator.className === 'status-indicator dnd', 'hostile-id row updated');
        assert.ok(otherIndicator.className === 'status-indicator offline', 'other row untouched');

        // A different id must match nothing and leave the DOM unchanged.
        counter.yielded = 0;
        PlexiJoin.updateRemoteUserPresence('no-such-user', 'inst"\\x', 'online');
        assert.ok(indicator.className === 'status-indicator dnd', 'no false positive on miss');
        assert.ok(counter.yielded === rows.length, 'a full scan is still bounded by row count');
    } finally {
        document.querySelectorAll = realQuerySelectorAll;
    }
});
