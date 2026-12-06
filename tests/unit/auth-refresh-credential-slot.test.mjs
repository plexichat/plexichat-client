// The bearer SESSION token and the X-API-Access-Token are distinct credential
// classes. Login, register, OAuth and 2FA all store the session token only in
// the bearer slot (state.token) and leave the API access-token slot alone, so
// a server with access_token_required=true keeps its legitimately registered
// API access token. PlexiAPI.refreshToken() used to copy the rotated session
// token into the access-token slot, clobbering that credential and echoing the
// session bearer as a second header on every later request. Pin that the
// rotated session token stays in the bearer slot and is never persisted. (The
// parallel silent-refresh helper in core.js is owned by another work stream
// and is intentionally out of scope for this regression.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://host/app.html' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const core = await import('../../src/js/api/core.js');
const { state } = await import('../../src/js/api/state.js');
const { refreshToken } = await import('../../src/js/api/auth.js');

function jsonResponse(status, body) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null },
        json: async () => body,
    };
}

const LEGIT_API_TOKEN = 'legit-api-access-token';

test('refreshToken() keeps the rotated session token out of the API access-token slot', async () => {
    core._setAccessToken(LEGIT_API_TOKEN);
    globalThis.fetch = async () => jsonResponse(200, {
        status: 'success',
        token: 'rotated-session-token',
    });

    const result = await refreshToken();

    assert.equal(state.token, 'rotated-session-token', 'bearer slot receives the rotated session token');
    assert.equal(
        state.accessToken,
        LEGIT_API_TOKEN,
        'a distinct, legitimately registered API access token must survive refresh',
    );
    assert.equal(result.token, 'rotated-session-token');
});

test('refreshToken() never persists the session token to browser storage', async () => {
    core._setAccessToken(null);
    globalThis.fetch = async () => jsonResponse(200, {
        status: 'success',
        token: 'do-not-persist-me',
    });

    await refreshToken();

    assert.equal(window.sessionStorage.getItem('plexichat_api_access_token'), null);
    assert.equal(window.localStorage.getItem('plexichat_api_access_token'), null);
    assert.equal(window.localStorage.getItem('plexichat-token'), null);
});
