// Usability regression: when the server denies an action with HTTP 403 but
// supplies no error message, api/core.js request() resolved with the generic,
// misleading string "Authentication failed". Call sites show error.message
// straight in a toast, so a user who simply lacked permission was told their
// authentication had failed, with no explanation of what went wrong. This
// asserts the user-facing message with scalar/boolean checks only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const { request } = await import('../../src/js/api/core.js');

/** A 403 with an empty error body — the server gave no explanation. */
function forbiddenResponse(body = {}) {
    return {
        status: 403,
        ok: false,
        headers: { get: () => null },
        json: async () => body,
    };
}

test('a bare 403 explains that the user lacks permission (not "Authentication failed")', async () => {
    globalThis.fetch = async () => forbiddenResponse();

    const result = await request('POST', '/servers/1/channels');

    assert.equal(result.error.code === 403, true, 'the 403 code must be preserved');
    assert.equal(/permission/i.test(result.error.message), true,
        'a 403 with no server message must explain the permission denial');
    assert.equal(/authentication failed/i.test(result.error.message), false,
        'a permission denial must not be mislabelled as an authentication failure');
});

test('a 403 with a specific server message keeps that message', async () => {
    globalThis.fetch = async () => forbiddenResponse({ error: { message: 'Only admins can do that' } });

    const result = await request('POST', '/servers/1/channels');

    assert.equal(result.error.code === 403, true);
    assert.equal(result.error.message === 'Only admins can do that', true,
        'a concrete server explanation must not be replaced by the generic fallback');
});
