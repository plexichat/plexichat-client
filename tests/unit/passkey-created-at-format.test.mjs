import test from 'node:test';
import assert from 'node:assert/strict';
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
