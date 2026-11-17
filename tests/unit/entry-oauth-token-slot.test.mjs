// Regression: the OAuth callback returns the same bearer SESSION token as the
// password login flow. It must be stored only in the bearer slot, never in the
// X-API-Access-Token slot. The old callback called _setAccessToken(token), so
// the session credential was echoed as a second header on every request (a
// credential-leak/logging sink) and clobbered a legitimately registered API
// access token, breaking all later calls when access_token_required=true.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';

async function runCallback() {
    const params = new URLSearchParams({ code: 'c', state: 's', provider: 'google' });
    const window = new Window({ url: `${ORIGIN}/oauth-callback.html?${params}` });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.location = window.location;
    globalThis.localStorage = window.localStorage;
    globalThis.sessionStorage = window.sessionStorage;
    globalThis.Notification = class {};

    const statusEl = window.document.createElement('div');
    statusEl.id = 'oauth-status';
    window.document.body.appendChild(statusEl);

    // The callback imports ./api, which mirrors the real facade onto
    // window.PlexiAPI. Import it first, then spy on the real method.
    const { PlexiAPI } = await import('../../src/js/api.js');
    const accessTokenSets = [];
    const realSetAccessToken = PlexiAPI._setAccessToken;
    PlexiAPI._setAccessToken = function (value) {
        if (value) accessTokenSets.push(value);
        return realSetAccessToken.call(this, value);
    };

    globalThis.fetch = async () => ({
        json: async () => ({ token: 'session-token-from-oauth' }),
    });

    await import(`../../src/js/entry-oauth-callback.js?case=${Math.random()}`);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    return { PlexiAPI, accessTokenSets, statusEl };
}

test('the OAuth session token is stored in the bearer slot only', async () => {
    const { PlexiAPI, accessTokenSets, statusEl } = await runCallback();
    assert.equal(statusEl.textContent.includes('Sign-in failed'), false, statusEl.textContent);
    assert.equal(
        PlexiAPI.token,
        'session-token-from-oauth',
        'bearer slot receives the session token',
    );
    assert.deepEqual(
        accessTokenSets,
        [],
        '_setAccessToken must never be called with a session token',
    );
});
