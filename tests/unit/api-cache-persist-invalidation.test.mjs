import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// api/cache.js reads localStorage / window inside its functions (and
// _schedulePersistentSave reaches for window.requestIdleCallback), so the
// happy-dom globals must exist before the module is exercised -- same pattern
// as settings-dual-store-regression.test.mjs.
const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;

const cache = await import('../../src/js/api/cache.js');

const STORAGE_KEY = 'plexichat_api_cache';
const SETTINGS_KEY = 'GET:/users/@me/settings';

// Mirror a real reload: the in-memory cache and the localStorage snapshot both
// hold the same still-unexpired entry.
function seedPersistedSettings() {
    const expires = Date.now() + 60000;
    const entry = { data: { theme: 'ocean' }, expires };
    localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
            version: cache.cacheVersion,
            timestamp: Date.now(),
            data: { [SETTINGS_KEY]: entry },
        }),
    );
    cache._cache.set(SETTINGS_KEY, { data: entry.data, expires });
}

beforeEach(() => {
    cache.cancelScheduledPersistentSave();
    localStorage.clear();
    cache._cache.clear();
});

test('invalidating a pattern prunes the persisted snapshot so a reload cannot resurrect it', async () => {
    seedPersistedSettings();
    // Non-vacuity: the stale snapshot really is present before invalidation.
    assert.match(localStorage.getItem(STORAGE_KEY), /users\/@me\/settings/);

    await cache.invalidateCache('/users/@me');
    cache.cancelScheduledPersistentSave();

    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
        const envelope = JSON.parse(raw);
        assert.ok(
            !envelope.data || !envelope.data[SETTINGS_KEY],
            'the invalidated entry must not survive in the persisted snapshot',
        );
    }
});

test('emptying the persistent cache removes the localStorage envelope', async () => {
    seedPersistedSettings();

    await cache.invalidateCache('/users/@me');
    cache.cancelScheduledPersistentSave();

    assert.equal(
        localStorage.getItem(STORAGE_KEY),
        null,
        'an empty snapshot must not outlive the entries it described',
    );
});
