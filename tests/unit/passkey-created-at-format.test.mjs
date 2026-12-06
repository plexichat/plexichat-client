import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The api/settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// passkeys.js touches `document`/`window` at import time, so the happy-dom
// globals must exist first.
const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// loadPasskeys renders only when WebAuthn is "supported".
window.PublicKeyCredential = function () {};
window.showToast = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
const { loadPasskeys, formatPasskeyCreatedAt } = await import(
    '../../src/js/settings/security/passkeys.js'
);
const { clearDateFormatterCache } = await import('../../src/js/ui/format.js');
const passkeysUrl = new URL('../../src/js/settings/security/passkeys.js', import.meta.url);

// 2024-01-01T00:00:00Z, the unit the passkey manager stamps (Unix milliseconds).
const CREATED_AT_MS = 1704067200000;
const EXPECTED = new Date(CREATED_AT_MS).toLocaleDateString();

async function renderMeta(passkey) {
    document.body.innerHTML =
        '<div id="passkey-list"></div><button id="add-passkey-btn"></button>';
    PlexiAPI.listPasskeys = async () => [passkey];
    await loadPasskeys();
    return document.querySelector('.passkey-meta');
}

test('renders a millisecond created_at as the real date, not year ~55000', async () => {
    const meta = await renderMeta({
        id: '1',
        device_name: 'Laptop',
        device_type: 'single_device',
        created_at: CREATED_AT_MS,
    });
    assert.ok(meta, 'passkey meta should render');
    assert.match(meta.textContent, /2024/);
    // Multiplying the milliseconds by 1000 lands in the year 55969.
    assert.doesNotMatch(meta.textContent, /1970|5\d{4}/);
});

test('still accepts a legacy seconds created_at', async () => {
    const meta = await renderMeta({
        id: '2',
        device_name: 'Phone',
        device_type: 'multi_device',
        created_at: Math.floor(CREATED_AT_MS / 1000),
    });
    assert.match(meta.textContent, /2024/);
});

test('falls back to Unknown when created_at is missing', async () => {
    const meta = await renderMeta({
        id: '3',
        device_name: 'Tablet',
        device_type: 'single_device',
        created_at: null,
    });
    assert.match(meta.textContent, /Unknown/);
});

test('formatPasskeyCreatedAt normalises both units', () => {
    assert.equal(formatPasskeyCreatedAt(CREATED_AT_MS), EXPECTED);
    assert.equal(formatPasskeyCreatedAt(CREATED_AT_MS / 1000), EXPECTED);
    assert.equal(formatPasskeyCreatedAt(null), 'Unknown');
    assert.equal(formatPasskeyCreatedAt(''), 'Unknown');
});

// `device_name` was escaped but `device_type` and `id` were interpolated raw
// into innerHTML. `device_type` is a free-form Optional[str] on the server, so
// a stored value carrying markup rendered as HTML; `id` was an unescaped
// `data-id="..."` attribute sink.
test('escapes a markup-bearing device_type instead of rendering it', async () => {
    const meta = await renderMeta({
        id: '4',
        device_name: 'Laptop',
        device_type: '<img src=x onerror="window.__pwned=1">',
        created_at: CREATED_AT_MS,
    });
    assert.ok(meta, 'passkey meta should render');
    assert.equal(
        meta.querySelector('img'),
        null,
        'device_type must not introduce an element into the DOM',
    );
    assert.match(meta.textContent, /<img src=x/, 'the raw text is shown, escaped');
});

test('escapes a quote-bearing id instead of breaking out of data-id', async () => {
    document.body.innerHTML =
        '<div id="passkey-list"></div><button id="add-passkey-btn"></button>';
    PlexiAPI.listPasskeys = async () => [
        {
            id: '" onmouseover="window.__pwned=1',
            device_name: 'Laptop',
            device_type: 'platform',
            created_at: CREATED_AT_MS,
        },
    ];
    await loadPasskeys();

    const item = document.querySelector('.passkey-item');
    assert.ok(item, 'the passkey row renders');
    assert.equal(
        item.getAttribute('onmouseover'),
        null,
        'no event-handler attribute may be injected through the id',
    );
    assert.equal(
        item.dataset.id,
        '" onmouseover="window.__pwned=1',
        'the full id survives as a data value',
    );
});

test('passkey date rows reuse one bounded formatter across many rows/re-renders', () => {
    clearDateFormatterCache();
    const expected = new Date(CREATED_AT_MS).toLocaleDateString();
    // Precompute expected cells before instrumenting: toLocaleDateString()
    // itself constructs a formatter and would skew the construction count.
    const expectedCells = Array.from({ length: 200 }, (_, i) =>
        new Date(CREATED_AT_MS + i * 86400000).toLocaleDateString());
    const RealDateTimeFormat = Intl.DateTimeFormat;
    let constructed = 0;
    globalThis.Intl.DateTimeFormat = class extends RealDateTimeFormat {
        constructor(...args) {
            super(...args);
            constructed += 1;
        }
    };
    try {
        assert.equal(formatPasskeyCreatedAt(CREATED_AT_MS), expected,
            'output remains byte-identical to Date#toLocaleDateString()');
        assert.equal(formatPasskeyCreatedAt(CREATED_AT_MS), expected);
        assert.equal(constructed, 1, 'two rows sharing an instant build one formatter');
        for (let i = 0; i < 200; i += 1) {
            assert.equal(
                formatPasskeyCreatedAt(CREATED_AT_MS + i * 86400000),
                expectedCells[i],
                `row ${i} still formats its own instant`,
            );
        }
        assert.equal(constructed, 1, '200 more row renders build no extra formatter');
    } finally {
        globalThis.Intl.DateTimeFormat = RealDateTimeFormat;
        clearDateFormatterCache();
    }
});

test('the per-row toLocaleDateString formatter construction is gone', () => {
    const src = readFileSync(passkeysUrl, 'utf8');
    assert.match(src, /getDateTimeFormatter\(PASSKEY_DATE_FORMAT_KIND, PASSKEY_DATE_FORMAT_OPTIONS\)/);
    assert.doesNotMatch(src, /new Date\(ms\)\.toLocaleDateString\(\)/);
});
