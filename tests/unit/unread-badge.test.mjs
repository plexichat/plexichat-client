import test from 'node:test';
import assert from 'node:assert/strict';

import { computeTotalUnread } from '../../src/js/unread-badge.js';

test('mention message counted once, not twice (channel + notification overlap)', () => {
    // 10 ordinary channel unread + 1 mention (which raised both counters)
    const counts = { '100': 10, '200': 1 };
    const notifTotal = 1;
    assert.equal(computeTotalUnread(counts, notifTotal), 11);
});

test('max semantics: notification-only traffic (muted channel mention) still shows', () => {
    const counts = { '100': 2 };
    assert.equal(computeTotalUnread(counts, 5), 5);
});

test('plain channel unread with zero notifications', () => {
    assert.equal(computeTotalUnread({ a: 3, b: 4 }, 0), 7);
});

test('empty state renders no badge', () => {
    assert.equal(computeTotalUnread({}, 0), 0);
    assert.equal(computeTotalUnread(undefined, undefined), 0);
});

test('non-numeric and negative values are clamped, not NaN', () => {
    assert.equal(computeTotalUnread({ a: Number.NaN, b: 'x' }, Number.NaN), 0);
    assert.equal(computeTotalUnread({ a: -5 }, -3), 0);
});
