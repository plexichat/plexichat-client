/**
 * Federated Join gateway frames must not cause type confusion or cache-key
 * collisions.
 *
 * `PlexiJoin` registers listeners for `Join_message` / `Join_status` on the
 * federated WebSocket. Those frames are controlled by a remote instance, so
 * `event.detail`, its `payload`, and every id inside it are untrusted. The
 * handlers used to deref them without any type guard:
 *
 *   - `const { author, instance_id } = data.payload` throws when `payload` is
 *     missing or a primitive, aborting the whole event listener.
 *   - `formatRemoteUser()` calls `instance_id.slice(0, 8)`; a numeric id throws
 *     a TypeError ("instance_id.slice is not a function").
 *   - object ids stringify to "[object Object]" and are written straight into
 *     the `remoteUsers` Map as cache keys.
 *   - the key is a plain `${instance_id}:${user_id}` concatenation, so the
 *     pairs ("a", "b:c") and ("a:b", "c") collide onto one key. A hostile peer
 *     can poison another user's cached row (avatar/name/presence) by choosing a
 *     rid that splits the same way.
 *
 * These are real integrity/robustness defects, not cosmetic ones. The fix adds
 * scalar-only id coercion, payload type guards and a collision-free composite
 * key; this suite pins all three behaviours with boolean assertions.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = {
    currentUser: { id: '1000000000000000001', username: 'me' },
};
globalThis.PlexiAPI = { async request() { return {}; } };
globalThis.alert = () => {};
globalThis.confirm = () => true;
window.confirm = () => true;

// Force the render path in handleRemoteMessage so formatRemoteUser() runs.
window.PlexiChannels = { currentChannelId: 'channel-1' };
window.PlexiMessages = { renderRemoteMessage() {} };
window.PlexiTyping = { showRemoteTyping() {} };
window.PlexiFriends = {
    addOrUpdateDM() {},
    openOrCreateDM() {},
};

await import('../../src/js/join.js');
const PlexiJoin = window.PlexiJoin;

function channelMessage(instanceId, userId, username) {
    return {
        message_type: 'channel_message',
        payload: {
            channel_id: 'channel-1',
            author: { id: userId, username },
            content: 'hello',
            instance_id: instanceId,
        },
    };
}

test('malformed Join_message frames do not throw inside the WS listener', () => {
    const malformed = [
        null,
        'not-an-object',
        42,
        [],
        { message_type: 'channel_message' },                       // no payload
        { message_type: 'channel_message', payload: null },
        { message_type: 'channel_message', payload: 'a string' },
        { message_type: 'user_dm', payload: [] },
        { message_type: 'typing', payload: null },
        { message_type: 'presence', payload: undefined },
    ];
    const threw = [];
    for (const frame of malformed) {
        try {
            PlexiJoin.handleJoinMessage(frame);
        } catch (err) {
            threw.push(String(err));
        }
    }
    assert.equal(
        threw.length === 0,
        true,
        `malformed federated frames must not throw (saw: ${threw.join('; ')})`,
    );
});

test('a numeric instance_id does not throw on the presence/typing render path', () => {
    PlexiJoin.remoteUsers.clear();
    const numericIdFrame = {
        message_type: 'channel_message',
        payload: {
            channel_id: 'channel-1',
            author: { id: 'u1', username: 'remote' },
            content: 'hello',
            instance_id: 12345, // number, not a string -> .slice() would throw
        },
    };
    let threw = false;
    try {
        PlexiJoin.handleJoinMessage(numericIdFrame);
    } catch {
        threw = true;
    }
    assert.equal(threw, false, 'numeric remote ids must be coerced, not dereferenced');
});

test('object ids are never written into the remoteUsers cache as "[object Object]"', () => {
    PlexiJoin.remoteUsers.clear();
    PlexiJoin.handleJoinMessage(channelMessage({}, {}, 'remote'));
    PlexiJoin.handleJoinMessage({
        message_type: 'presence',
        payload: { user_id: {}, instance_id: {}, status: 'online' },
    });
    const keys = [...PlexiJoin.remoteUsers.keys()];
    const hasTypeConfusedKey = keys.some((key) => key.includes('[object Object]'));
    assert.equal(
        hasTypeConfusedKey,
        false,
        `cache keys must be scalar ids only (saw ${JSON.stringify(keys)})`,
    );
});

test('distinct (instance_id, user_id) pairs never collide in the remoteUsers cache', () => {
    PlexiJoin.remoteUsers.clear();
    // Old code produced "a:b:c" for BOTH pairs; the second overwrote the first.
    PlexiJoin.handleJoinMessage(channelMessage('a', 'b:c', 'victim'));
    PlexiJoin.handleJoinMessage(channelMessage('a:b', 'c', 'attacker'));
    assert.equal(
        PlexiJoin.remoteUsers.size,
        2,
        'colon-containing remote ids must stay in separate cache entries',
    );
    const names = [...PlexiJoin.remoteUsers.values()].map((u) => u.username).sort();
    assert.equal(
        JSON.stringify(names) === JSON.stringify(['attacker', 'victim']),
        true,
        'neither collaborator may poison the other\'s cached identity',
    );
});

test('malformed Join_status frames do not throw or cache bogus joins', () => {
    PlexiJoin.activeJoins.clear();
    const malformed = [
        null,
        'text',
        [],
        { type: 'Join_created' },
        { type: 'Join_created', Join_id: {}, remote_instance_id: {} },
        { type: 'Join_broken' },
        { type: 'Join_request' },
    ];
    const threw = [];
    for (const frame of malformed) {
        try {
            PlexiJoin.handleJoinStatusUpdate(frame);
        } catch (err) {
            threw.push(String(err));
        }
    }
    assert.equal(threw.length === 0, true, `Join_status frames must not throw (saw: ${threw.join('; ')})`);
    const badKeys = [...PlexiJoin.activeJoins.keys()].filter((k) => k.includes('[object Object]'));
    assert.equal(badKeys.length === 0, true, 'bogus object Join ids must not be cached');
});
