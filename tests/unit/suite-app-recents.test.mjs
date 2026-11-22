import test from 'node:test';
import assert from 'node:assert/strict';

import {
    clearRecentApps,
    getRecentApps,
    recordRecentApp,
    SUITE_RECENTS_KEY,
} from '../../src/js/suite/shared/recents.js';

function memoryStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem: (key) => (values.has(key) ? values.get(key) : null),
        setItem: (key, value) => { values.set(key, String(value)); },
        removeItem: (key) => { values.delete(key); },
    };
}

test('recordRecentApp inserts at front, de-duplicates and respects max', () => {
    const storage = memoryStorage();
    assert.deepEqual(recordRecentApp('plexisum', { storage, max: 3 }), ['plexisum']);
    assert.deepEqual(recordRecentApp('plexiscribe', { storage, max: 3 }), ['plexiscribe', 'plexisum']);
    assert.deepEqual(recordRecentApp('plexisum', { storage, max: 3 }), ['plexisum', 'plexiscribe']);
    assert.deepEqual(recordRecentApp('plexistash', { storage, max: 3 }), ['plexistash', 'plexisum', 'plexiscribe']);
    assert.deepEqual(getRecentApps({ storage, max: 3 }), ['plexistash', 'plexisum', 'plexiscribe']);
});

test('unknown app ids, non-arrays and malformed JSON are ignored safely', () => {
    const storage = memoryStorage({ [SUITE_RECENTS_KEY]: '"not-an-array"' });
    assert.deepEqual(getRecentApps({ storage }), []);

    storage.setItem(SUITE_RECENTS_KEY, '["nope", "plexisum", 7, "plexisum"]');
    assert.deepEqual(getRecentApps({ storage }), ['plexisum']);

    storage.setItem(SUITE_RECENTS_KEY, '{broken');
    assert.deepEqual(getRecentApps({ storage }), []);
});

test('only known apps survive and an allow-list narrows the result', () => {
    const ids = ['plexisum', 'plexiscribe', 'plexistash', 'plexiboard', 'plexiscript', 'plexichat', 'bogus'];
    const storage = memoryStorage({ [SUITE_RECENTS_KEY]: JSON.stringify(ids) });
    assert.equal(getRecentApps({ storage, max: 99 }).length, 6);
    assert.deepEqual(getRecentApps({ storage, max: 2 }), ['plexisum', 'plexiscribe']);
    assert.deepEqual(
        getRecentApps({ storage, allowed: ['plexisum', 'plexiscribe'] }),
        ['plexisum', 'plexiscribe'],
    );
});

test('blocked storage degrades to an empty list and never throws', () => {
    const blocked = {
        getItem() { throw new Error('denied'); },
        setItem() { throw new Error('denied'); },
        removeItem() { throw new Error('denied'); },
    };
    assert.deepEqual(getRecentApps({ storage: blocked }), []);
    assert.deepEqual(recordRecentApp('plexisum', { storage: blocked }), ['plexisum']);
    assert.equal(clearRecentApps({ storage: blocked }), false);
});

test('clearRecentApps removes the persisted key', () => {
    const storage = memoryStorage();
    recordRecentApp('plexisum', { storage });
    assert.equal(clearRecentApps({ storage }), true);
    assert.deepEqual(getRecentApps({ storage }), []);
});
