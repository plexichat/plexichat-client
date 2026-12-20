// Regression: the coalescing settings queue is module-level state and survives
// a same-tab account switch while the API client is re-pointed at the new
// session. A debounced write queued by user A therefore fired under user B's
// credentials and silently applied A's value to B's account. The queue must
// record an owner per key (and per waiter), drop writes whose owner is gone and
// reject their promises so a caller never treats the discarded write as saved.
//
// Plain fetch stub; assertions are scalar (request method/body) only.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The api modules use Vite-style extensionless relative imports in places.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const AppState = { currentUser: null };
globalThis.AppState = AppState;
window.AppState = AppState;

const calls = [];
globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    let body;
    try {
        body = options.body ? JSON.parse(options.body) : undefined;
    } catch {
        body = options.body;
    }
    calls.push({ method, url: String(url), body });
    return {
        status: 200,
        headers: { get: () => null },
        json: async () => ({ success: true }),
    };
};

const { state } = await import('../../src/js/api/state.js');
const core = await import('../../src/js/api/core.js');
const settings = await import('../../src/js/api/settings.js');

state.baseUrl = 'https://test.invalid/api/v1';

beforeEach(async () => {
    calls.length = 0;
    AppState.currentUser = null;
    await core.invalidateCache();
});

const bulkPuts = () => calls.filter(
    (c) => c.method === 'PUT' && c.url.endsWith('/users/@me/settings/bulk'),
);

test('a coalesced write queued by user A is not applied after switching to B', async () => {
    AppState.currentUser = { id: 'user-a' };
    const pending = settings.setSetting('theme', 'secret-from-a');
    // Same-tab account switch inside the debounce window.
    AppState.currentUser = { id: 'user-b' };

    await assert.rejects(pending, /signed-in account changed/);
    assert.deepEqual(bulkPuts(), [], 'user A value must never be written under user B');
});

test('user B writes still flush after an abandoned user A write', async () => {
    AppState.currentUser = { id: 'user-a' };
    const pendingA = settings.setSetting('theme', 'a-theme');
    AppState.currentUser = { id: 'user-b' };
    const pendingB = settings.setSetting('accent', '#ffffff');

    await assert.rejects(pendingA, /signed-in account changed/);
    await pendingB;

    const puts = bulkPuts();
    assert.equal(puts.length, 1, 'one bulk write leaves the queue');
    assert.deepEqual(puts[0].body, { accent: '#ffffff' }, 'only user B value is sent');
});

test('same-account writes still coalesce into one bulk request', async () => {
    AppState.currentUser = { id: 'user-a' };
    const first = settings.setSetting('theme', 'dark');
    const second = settings.setSetting('accent', '#000000');

    await Promise.all([first, second]);
    const puts = bulkPuts();
    assert.equal(puts.length, 1);
    assert.deepEqual(puts[0].body, { theme: 'dark', accent: '#000000' });
});

test('a write queued before the session resolves is adopted by the first account', async () => {
    // Boot window: no user yet, then the session resolves before the flush.
    const pending = settings.setSetting('theme', 'boot-theme');
    AppState.currentUser = { id: 'user-a' };

    await pending;
    assert.deepEqual(bulkPuts()[0].body, { theme: 'boot-theme' });
});
