import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Federation input (the /Join/list response and Join_* gateway events) is
// controlled by a remote instance. A hostile peer can stream an unlimited
// number of distinct Join ids / federated user ids, so both client-side caches
// must be bounded. Without a cap the Maps grow for the lifetime of the tab —
// a slow memory-exhaustion vector that a single peer can drive.

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.AppState = {
    currentUser: { id: '1000000000000000001', username: 'me' },
};

globalThis.PlexiAPI = {
    async request() {
        return {};
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

const {
    PlexiJoin,
    MAX_ACTIVE_JOINS,
    MAX_REMOTE_USERS,
} = await import('../../src/js/join.js');

// Join logs every federated event to console.log; keep the suite output clean.
let realLog;
before(() => {
    realLog = console.log;
    console.log = () => {};
});
after(() => {
    console.log = realLog;
});

function resetCaches() {
    PlexiJoin.activeJoins.clear();
    PlexiJoin.remoteUsers.clear();
}

function floodJoins(count) {
    for (let i = 0; i < count; i += 1) {
        PlexiJoin.handleJoinStatusUpdate({
            type: 'Join_created',
            Join_id: `join-${i}`,
            remote_instance_id: `instance-${i}`,
        });
    }
}

function floodRemoteUsers(count) {
    for (let i = 0; i < count; i += 1) {
        PlexiJoin.handleRemoteMessage({
            payload: {
                channel_id: 'channel-1',
                author: { id: `user-${i}`, username: `User ${i}` },
                content: 'hello',
                instance_id: `instance-${i}`,
            },
        });
    }
}

test('active Joins cache is bounded against a flood of Join_created events', () => {
    resetCaches();
    assert.ok(MAX_ACTIVE_JOINS > 0);

    floodJoins(MAX_ACTIVE_JOINS * 3 + 5);

    assert.ok(
        PlexiJoin.activeJoins.size <= MAX_ACTIVE_JOINS,
        `activeJoins grew to ${PlexiJoin.activeJoins.size} (cap ${MAX_ACTIVE_JOINS})`,
    );
    // Map eviction is FIFO on insertion order: the newest Join must survive.
    assert.ok(PlexiJoin.activeJoins.has(`join-${MAX_ACTIVE_JOINS * 3 + 4}`));
    // ...and the oldest must have been evicted.
    assert.ok(!PlexiJoin.activeJoins.has('join-0'));
});

test('remote user cache is bounded against a flood of federated messages', () => {
    resetCaches();
    assert.ok(MAX_REMOTE_USERS > 0);

    floodRemoteUsers(MAX_REMOTE_USERS + 25);

    assert.ok(
        PlexiJoin.remoteUsers.size <= MAX_REMOTE_USERS,
        `remoteUsers grew to ${PlexiJoin.remoteUsers.size} (cap ${MAX_REMOTE_USERS})`,
    );
    // joinUserKey() JSON-encodes the [instanceId, userId] pair so the two
    // components stay separable; the old `${instance}:${user}` concatenation
    // is no longer the cache key shape.
    const remoteKey = (instanceId, userId) => JSON.stringify([instanceId, userId]);
    const newest = remoteKey(
        `instance-${MAX_REMOTE_USERS + 24}`,
        `user-${MAX_REMOTE_USERS + 24}`,
    );
    assert.ok(PlexiJoin.remoteUsers.has(newest));
    assert.ok(!PlexiJoin.remoteUsers.has(remoteKey('instance-0', 'user-0')));
});

test('updating an existing cache key never evicts an unrelated entry', () => {
    resetCaches();
    floodJoins(MAX_ACTIVE_JOINS);
    const originalFirstKey = PlexiJoin.activeJoins.keys().next().value;

    // A presence/status refresh re-sets an existing key. It must not count
    // toward the cap and evict the oldest entry.
    PlexiJoin.handleJoinStatusUpdate({
        type: 'Join_created',
        Join_id: originalFirstKey,
        remote_instance_id: 'refreshed',
    });

    assert.equal(PlexiJoin.activeJoins.size, MAX_ACTIVE_JOINS);
    assert.ok(PlexiJoin.activeJoins.has(originalFirstKey));
});
