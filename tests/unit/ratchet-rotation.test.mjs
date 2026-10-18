import test from 'node:test';
import assert from 'node:assert/strict';

// Regression guard for the RATCHET_UPDATE path: the singleton created by
// features/ratchet.js must be reachable from websocket-dispatch, and
// invalidating a channel must drop BOTH the module interval cache and the
// PlexiRatchet instance's in-memory map. Previously the dispatcher looked up
// window.__plexiRatchetInstance, which was never assigned, so a rotation left
// the instance holding a stale key.

globalThis.window = globalThis;

const intervalStore = new Map();
window.cacheChannelRatchetInterval = (channelId, interval) =>
    intervalStore.set(String(channelId), interval);
window.getCachedChannelRatchetInterval = (channelId) =>
    intervalStore.get(String(channelId)) || null;
window.invalidateChannelRatchetInterval = (channelId) =>
    intervalStore.delete(String(channelId));

const instances = [];
class FakeRatchet {
    constructor(options) {
        this.options = options;
        this._intervals = new Map();
        instances.push(this);
    }
    invalidate(channelId) {
        const key = String(channelId);
        this._intervals.delete(key);
        if (this.options.cache && typeof this.options.cache.delete === 'function') {
            this.options.cache.delete(key);
        }
    }
}

globalThis.PlexiRatchet = FakeRatchet;
globalThis.PlexiAPI = {
    async getChannelRatchet() {
        return { interval: { interval_id: '1', start_key: 'AA==' } };
    },
    async getChannelIntervals() {
        return [];
    },
};

const { decryptMessageForRender, invalidateChannelRatchet } = await import(
    '../../src/js/features/ratchet.js'
);

test('decrypting a message exposes the live ratchet instance on window', async () => {
    await decryptMessageForRender('42', { id: '1', content: 'plain' });
    assert.equal(instances.length, 1, 'a PlexiRatchet singleton must be created');
    assert.equal(
        window.__plexiRatchetInstance,
        instances[0],
        'websocket-dispatch must be able to reach the instance',
    );
});

test('a RATCHET_UPDATE evicts the cached and in-memory interval', async () => {
    const ratchet = window.__plexiRatchetInstance;
    window.cacheChannelRatchetInterval('99', { interval_id: '1', start_key: 'AA==' });
    ratchet._intervals.set('99', { interval_id: '1', start_key: 'AA==' });

    invalidateChannelRatchet('99');

    assert.equal(
        window.getCachedChannelRatchetInterval('99'),
        null,
        'the cached interval must be dropped',
    );
    assert.equal(
        ratchet._intervals.has('99'),
        false,
        'the live instance must not hold a stale interval',
    );
});

test('window.invalidateChannelRatchet is bridged for the dispatcher', () => {
    assert.equal(typeof window.invalidateChannelRatchet, 'function');
});
