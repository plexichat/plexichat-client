import test from 'node:test';
import assert from 'node:assert/strict';

import { mergeRelationshipSnapshot } from '../../src/js/friends/merge-snapshot.js';

// F3: a gateway RELATIONSHIP_ADD/REMOVE can land while the HTTP snapshot
// fetch is in flight. Applying the snapshot unconditionally clobbered the
// newer WS events; the merge replays WS-touched entries on top.

function rel(userId, status = 'friend', extra = {}) {
    return Object.assign({ user_id: String(userId), status }, extra);
}

test('no WS changes during fetch: snapshot applied as-is', () => {
    const before = [rel(1), rel(2)];
    const fetched = [rel(1), rel(2), rel(3)];
    const now = [...before];
    const merged = mergeRelationshipSnapshot(before, fetched, now);
    assert.deepEqual(
        merged.map((r) => r.user_id),
        ['1', '2', '3'],
    );
});

test('WS add during fetch survives the snapshot', () => {
    const before = [rel(1)];
    const fetched = [rel(1)];
    // WS added user 9 (friend request) while the fetch was in flight.
    const now = [rel(1), rel(9, 'pending_incoming')];
    const merged = mergeRelationshipSnapshot(before, fetched, now);
    assert.deepEqual(
        merged.map((r) => r.user_id).sort(),
        ['1', '9'],
    );
});

test('WS remove during fetch stays removed even when snapshot still has it', () => {
    const before = [rel(1), rel(2)];
    const fetched = [rel(1), rel(2)]; // snapshot predates the removal
    // WS removed user 2 while the fetch was in flight.
    const now = [rel(1)];
    const merged = mergeRelationshipSnapshot(before, fetched, now);
    assert.deepEqual(
        merged.map((r) => r.user_id),
        ['1'],
    );
});

test('WS update during fetch beats the snapshot copy', () => {
    const before = [rel(1, 'friend'), rel(2, 'friend')];
    const fetched = [rel(1, 'friend'), rel(2, 'friend')];
    // WS upgraded user 2 to blocked while the fetch was in flight.
    const now = [rel(1, 'friend'), rel(2, 'blocked')];
    const merged = mergeRelationshipSnapshot(before, fetched, now);
    const byId = new Map(merged.map((r) => [r.user_id, r]));
    assert.equal(byId.get('2').status, 'blocked');
    assert.equal(byId.get('1').status, 'friend');
});

test('combined WS add + remove + update over one fetch', () => {
    // Untouched entries keep their object identity across the fetch window;
    // only WS-replaced entries become new objects.
    const u1 = rel(1);
    const u2 = rel(2);
    const u3 = rel(3);
    const before = [u1, u2, u3];
    const fetched = [rel(1), rel(2), rel(3), rel(4)]; // snapshot at request time
    // WS events during the window: u1 upgraded to blocked (new object),
    // u2 removed, u5 added.
    const u1Blocked = rel(1, 'blocked');
    const u5 = rel(5, 'pending_incoming');
    const now = [u1Blocked, u3, u5]; // u3 is the same object as before
    const merged = mergeRelationshipSnapshot(before, fetched, now);
    const byId = new Map(merged.map((r) => [r.user_id, r]));
    assert.deepEqual([...byId.keys()].sort(), ['1', '3', '4', '5']);
    assert.equal(byId.get('1').status, 'blocked'); // WS update wins
    assert.equal(byId.get('2'), undefined); // WS remove honored
    assert.equal(byId.get('5').status, 'pending_incoming'); // WS add survives
});

test('deduplicates entries with the same user_id', () => {
    const before = [rel(1)];
    const fetched = [rel(1), rel(1, 'friend', { dup: true })];
    const now = [rel(1)];
    const merged = mergeRelationshipSnapshot(before, fetched, now);
    assert.equal(merged.length, 1);
});