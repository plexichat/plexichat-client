import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const versionsUrl = new URL('../../src/js/suite/apps/plexistash/versions.js', import.meta.url);
const { buildVersionComparison } = await import(versionsUrl);
const { clearDateFormatterCache } = await import('../../src/js/ui/format.js');

test('version date cells reuse one bounded formatter across every row', () => {
    const TS = 1700000000123;
    const expected = new Date(TS).toLocaleString();

    const RealDateTimeFormat = Intl.DateTimeFormat;
    let constructed = 0;
    globalThis.Intl.DateTimeFormat = class extends RealDateTimeFormat {
        constructor(...args) {
            super(...args);
            constructed += 1;
        }
    };
    try {
        const first = buildVersionComparison({ created_at: TS }, { created_at: TS });
        const created = first.find((r) => r.key === 'created_at');
        assert.equal(created.before, expected, 'first cell matches toLocaleString()');
        assert.equal(created.after, expected, 'second cell matches toLocaleString()');
        assert.equal(constructed, 1, 'two cells sharing an instant build one formatter');

        // 200 more render-like comparisons with distinct timestamps still reuse it.
        for (let i = 0; i < 200; i += 1) {
            buildVersionComparison({ created_at: TS + i * 1000 }, { created_at: TS + i * 1000 + 1 });
        }
        assert.equal(constructed, 1, 'many rows / re-renders build only one formatter');
    } finally {
        globalThis.Intl.DateTimeFormat = RealDateTimeFormat;
        clearDateFormatterCache();
    }
});

test('the per-row toLocaleString formatter construction is gone', () => {
    const src = readFileSync(versionsUrl, 'utf8');
    assert.match(src, /getDateTimeFormatter\(VERSION_DATE_FORMAT_KIND, VERSION_DATE_FORMAT_OPTIONS\)/);
    assert.doesNotMatch(src, /date\.toLocaleString\(\)/, 'the per-row formatter construction is gone');
});
