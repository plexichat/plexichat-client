import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const helperUrl = new URL('../../src/js/suite/apps/plexistash/item-date-format.js', import.meta.url);
const stashHomeUrl = new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url);
const { formatStashItemDate } = await import(helperUrl);
const { clearDateFormatterCache } = await import('../../src/js/ui/format.js');

test('PlexiStash item-meta rows build one bounded formatter across many calls', () => {
    const base = 1700000000123;
    // Expected strings are computed BEFORE the constructor spy is installed so
    // toLocaleDateString() itself cannot inflate the construction counter.
    const stamps = Array.from({ length: 200 }, (_, i) => base + i * 86400000);
    const expected = stamps.map((t) => new Date(t).toLocaleDateString());
    assert.equal(formatStashItemDate(base), expected[0]);

    const RealDateTimeFormat = Intl.DateTimeFormat;
    let constructed = 0;
    globalThis.Intl.DateTimeFormat = class extends RealDateTimeFormat {
        constructor(...args) {
            super(...args);
            constructed += 1;
        }
    };
    try {
        clearDateFormatterCache();
        for (let i = 0; i < stamps.length; i += 1) {
            assert.equal(formatStashItemDate(stamps[i]), expected[i]);
        }
        assert.equal(constructed, 1, '200 distinct item rows build exactly one formatter');

        for (let i = 0; i < 200; i += 1) formatStashItemDate(base);
        assert.equal(constructed, 1, 're-renders of unchanged rows build no new formatter');
    } finally {
        globalThis.Intl.DateTimeFormat = RealDateTimeFormat;
        clearDateFormatterCache();
    }
});

test('invalid timestamp keeps the legacy Invalid Date label', () => {
    assert.equal(formatStashItemDate(NaN), 'Invalid Date');
});

test('the per-row toLocaleDateString construction is gone from stashItemMetaLine', () => {
    const src = readFileSync(stashHomeUrl, 'utf8');
    assert.match(src, /import \{ formatStashItemDate \} from '\.\/item-date-format\.js';/);
    assert.match(src, /parts\.push\(formatStashItemDate\(modifiedAt\)\);/);
    assert.doesNotMatch(src, /new Date\(modifiedAt\)\.toLocaleDateString\(\)/);
});
