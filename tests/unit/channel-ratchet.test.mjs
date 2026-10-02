import test from 'node:test';
import assert from 'node:assert/strict';

// channel-ratchet.js registers itself on globalThis when imported as ESM
// (it predates ESM exports; see the module.exports / globalThis tail).
await import('../../src/js/channel-ratchet.js');
const { PlexiRatchet, __plexiRatchetInternals } = globalThis;

const { WIRE_PREFIX, KEY_BYTES } = __plexiRatchetInternals;

function makeStartKey() {
    const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
    return btoa(String.fromCharCode(...key));
}

function makeApi({ interval, intervals } = {}) {
    const activeInterval = interval === null ? null : { interval_id: 1, start_key: makeStartKey(), ...(interval ?? {}) };
    return {
        getChannelRatchetCalls: [],
        getChannelIntervalsCalls: [],
        async getChannelRatchet(channelId) {
            this.getChannelRatchetCalls.push(channelId);
            if (activeInterval) return { interval: activeInterval };
            return null;
        },
        async getChannelIntervals(channelId) {
            this.getChannelIntervalsCalls.push(channelId);
            return intervals ?? [];
        },
    };
}

function makeRatchet(api, cache) {
    return new PlexiRatchet({ api, ...(cache ? { cache } : {}) });
}

test('encrypt produces a v3 envelope and decrypt round-trips it', async () => {
    const api = makeApi();
    const ratchet = makeRatchet(api);
    const envelope = await ratchet.encrypt('42', '9001', 'hello ratchet');
    assert.ok(envelope.startsWith(WIRE_PREFIX + '1:'), 'envelope must carry the wire prefix and interval id');
    const plaintext = await ratchet.decrypt('42', '9001', envelope);
    assert.equal(plaintext, 'hello ratchet');
});

test('per-message keys advance with message id: same plaintext encrypts differently and cross-decryption fails', async () => {
    const api = makeApi();
    const ratchet = makeRatchet(api);
    const a = await ratchet.encrypt('42', '1001', 'same text');
    const b = await ratchet.encrypt('42', '1002', 'same text');
    assert.notEqual(a, b, 'distinct message ids must derive distinct keys/ciphertexts');
    // Decrypting message 1002's envelope as message 1001 must fail (wrong key).
    await assert.rejects(() => ratchet.decrypt('42', '1001', b), /decryption failed/);
});

test('interval rotation invalidates the cached active interval and refetches from the server', async () => {
    const firstKey = makeStartKey();
    let served = { interval_id: 1, start_key: firstKey };
    const api = {
        calls: 0,
        async getChannelRatchet() {
            this.calls += 1;
            return { interval: served };
        },
    };
    const deleted = [];
    const cache = {
        store: new Map(),
        async get(k) {
            return this.store.get(k);
        },
        async set(k, v) {
            this.store.set(k, v);
        },
        async delete(k) {
            deleted.push(k);
            this.store.delete(k);
        },
    };
    const ratchet = makeRatchet(api, cache);

    const env1 = await ratchet.encrypt('7', '1', 'epoch one');
    assert.equal(await ratchet.decrypt('7', '1', env1), 'epoch one');

    // Server rotates to interval 2.
    served = { interval_id: 2, start_key: makeStartKey() };
    ratchet.invalidate('7');
    assert.deepEqual(deleted, ['7'], 'invalidation must drop the cached interval');

    const env2 = await ratchet.encrypt('7', '2', 'epoch two');
    assert.ok(env2.startsWith(WIRE_PREFIX + '2:'), 'new messages must use the rotated interval');
    // Old-interval traffic still decrypts via the server interval-list fallback:
    // the active interval is now the rotated one (2), so _findInterval must
    // resolve interval 1 from getChannelIntervals.
    const api2 = makeApi({
        interval: served,
        intervals: [{ interval_id: 1, start_key: firstKey }],
    });
    const oldRatchet = makeRatchet(api2);
    assert.equal(await oldRatchet.decrypt('7', '1', env1), 'epoch one');
    assert.ok(api2.getChannelIntervalsCalls.length > 0, 'fallback must consult the interval list endpoint');
});

test('malformed envelopes are rejected without touching crypto', async () => {
    const ratchet = makeRatchet(makeApi());
    await assert.rejects(() => ratchet.decrypt('42', '1', 'ENC:2:AAAA'), /not a v3 ratchet envelope|malformed|invalid interval/);
    await assert.rejects(() => ratchet.decrypt('42', '1', 'garbage'), /not a v3 ratchet envelope/);
    await assert.rejects(() => ratchet.decrypt('42', '1', WIRE_PREFIX + 'nointervalhere'), /malformed v3 envelope/);
    await assert.rejects(() => ratchet.decrypt('42', '1', WIRE_PREFIX + '0x12:' + btoa('short')), /invalid interval id/);
    await assert.rejects(() => ratchet.decrypt('42', '1', WIRE_PREFIX + '1:' + btoa('tiny')), /envelope too short/);
});

test('getActiveInterval caches per channel and tolerates a missing server interval', async () => {
    const api = makeApi();
    const ratchet = makeRatchet(api);
    const first = await ratchet.getActiveInterval('99');
    const second = await ratchet.getActiveInterval('99');
    assert.deepEqual(first, second);
    assert.equal(api.getChannelRatchetCalls.filter((c) => c === '99').length, 1, 'second lookup must be served from cache');
    assert.equal(await makeRatchet(makeApi({ interval: null })).getActiveInterval('404'), null, 'no server interval yields null');
});

test('decrypts a server-produced v3 envelope (cross-implementation vector)', async () => {
    // Known-answer vector generated with the server's ChannelRatchetManager:
    // HKDF-SHA256(salt=interval_id, info=nonce||message_id||context_tag),
    // AAD="ENC:3:"+interval_id. Pins client/server wire-format compatibility,
    // including snowflake ids larger than Number.MAX_SAFE_INTEGER.
    const startKeyB64 = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
    const envelope =
        'ENC:3:1234567890123456789:AAECAwQFBgcICQoLq0pWzQoJ2HaEExRMexfoJCQ1L4TJIqD/zZ/3XmyqPS5/';
    const api = makeApi({
        interval: { interval_id: '1234567890123456789', start_key: startKeyB64 },
    });
    const ratchet = makeRatchet(api);
    assert.equal(
        await ratchet.decrypt('42', '987654321098765432', envelope),
        'cross-impl vector',
    );
});

test('a 64-bit interval id is accepted while leading zeros are rejected', async () => {
    const ratchet = makeRatchet(makeApi());
    // The canonical check must not round a snowflake-sized id via Number():
    // this reaches the length check rather than "invalid interval id".
    await assert.rejects(
        () =>
            ratchet.decrypt(
                '42',
                '1',
                WIRE_PREFIX + '1234567890123456789:' + btoa('short'),
            ),
        /envelope too short/,
    );
    await assert.rejects(
        () => ratchet.decrypt('42', '1', WIRE_PREFIX + '0123:' + btoa('short')),
        /invalid interval id/,
    );
});

test('an unsafe numeric message id is rejected instead of silently rounding', async () => {
    const ratchet = makeRatchet(makeApi());
    await assert.rejects(
        () => ratchet.encrypt('42', Number.MAX_SAFE_INTEGER + 2, 'x'),
        /must be passed as a string or BigInt/,
    );
});
