import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// entry-oauth-callback imports './api' (Vite-style directory import).
register(new URL('./extensionless-imports.mjs', import.meta.url));

// M5: entry-oauth-callback interpolates the `provider` URL param into the
// callback fetch URL. Without an allow-list, ?provider=../../admin made
// the browser fetch an arbitrary same-origin path. The entry now checks
// the provider against OAUTH_PROVIDERS before any fetch.

test('unknown provider is rejected before fetching', async () => {
    const window = new Window({ url: 'https://host/oauth-callback.html?code=c&state=s&provider=../../admin' });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.location = window.location;
    globalThis.localStorage = window.localStorage;
    globalThis.sessionStorage = window.sessionStorage;
    globalThis.Notification = class {};

    const statusEl = window.document.createElement('div');
    statusEl.id = 'oauth-status';
    window.document.body.appendChild(statusEl);

    let fetchCalled = 0;
    globalThis.fetch = async () => { fetchCalled++; return { json: async () => ({}) }; };

    await import('../../src/js/entry-oauth-callback.js');
    // happy-dom's readyState is already "complete" when the entry's
    // DOMContentLoaded listener registers, so fire it manually.
    window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
    await new Promise((r) => { setTimeout(r, 20); });

    assert.equal(fetchCalled, 0, 'no fetch may fire for a non-allow-listed provider');
    assert.match(statusEl.textContent, /unknown or missing provider/i);
});
