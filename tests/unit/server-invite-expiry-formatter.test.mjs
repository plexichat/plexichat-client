// PERF regression: the server-settings invite list formatted each row's expiry
// with a bare Date#toLocaleString(), constructing a fresh Intl.DateTimeFormat
// per row, per render. Assert one bounded formatter is built across many
// calls and that the output stays byte-identical. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.PlexiAPI = {};
win.renderSpinner = () => '<span></span>';

const { formatInviteExpiry } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);
const { clearDateFormatterCache } = await import('../../src/js/ui/format.js');
const srcUrl = new URL(
    '../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url
);

const BASE = 1704067200000; // 2024-01-01T00:00:00Z (Unix ms)
const STAMPS = Array.from({ length: 200 }, (_, i) => BASE + i * 86400000);

// Precompute expected output BEFORE instrumenting: toLocaleString() itself
// constructs an Intl.DateTimeFormat and would skew the construction count.
const EXPECTED = STAMPS.map((ms) => new Date(ms).toLocaleString());

test('invite expiry rows reuse one bounded formatter across many calls', () => {
    clearDateFormatterCache();
    const RealDateTimeFormat = Intl.DateTimeFormat;
    let constructed = 0;
    globalThis.Intl.DateTimeFormat = class extends RealDateTimeFormat {
        constructor(...args) {
            super(...args);
            constructed += 1;
        }
    };
    try {
        assert.equal(formatInviteExpiry(STAMPS[0]), EXPECTED[0]);
        assert.equal(formatInviteExpiry(STAMPS[0]), EXPECTED[0]);
        assert.equal(constructed, 1, 'two rows sharing an instant build one formatter');
        for (let i = 0; i < STAMPS.length; i += 1) {
            assert.equal(
                formatInviteExpiry(STAMPS[i]), EXPECTED[i],
                `row ${i} still formats its own instant`,
            );
        }
        assert.equal(constructed, 1, '200 more row renders build no extra formatter');
    } finally {
        globalThis.Intl.DateTimeFormat = RealDateTimeFormat;
        clearDateFormatterCache();
    }
});

test('invalid expiry keeps the old Invalid Date label', () => {
    assert.equal(formatInviteExpiry(NaN), 'Invalid Date');
});

test('the per-row toLocaleString formatter construction is gone', () => {
    const src = readFileSync(srcUrl, 'utf8');
    assert.match(src, /getDateTimeFormatter\(INVITE_EXPIRY_FORMAT_KIND, INVITE_EXPIRY_FORMAT_OPTIONS\)/);
    assert.doesNotMatch(src, /new Date\(expiryMs\)\.toLocaleString\(\)/);
});
