// Pins the device-management endpoints the settings screen calls. A device is
// not a session: `DELETE /auth/devices/{id}` revokes every session created from
// that machine, so the path and method matter more than the payload shape.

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

const { getDevices, renameDevice, revokeDevice } = await import(
    '../../src/js/api/devices.js'
);

function okResponse(body = { success: true }) {
    return {
        status: 200,
        headers: { get: () => null },
        json: async () => body,
    };
}

test('listing devices reads /auth/devices without the response cache', async () => {
    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return okResponse([{ id: '7', name: 'laptop', trusted: false }]);
    };

    const result = await getDevices();

    assert.equal(captured.options.method, 'GET');
    assert.match(captured.url, /\/auth\/devices$/);
    assert.equal(
        captured.options.headers['X-Plexichat-Request'],
        undefined,
        'a GET carries no mutating-request marker',
    );
    assert.deepEqual(result, [{ id: '7', name: 'laptop', trusted: false }]);
});

test('renaming a device PATCHes its id with a JSON name', async () => {
    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return okResponse();
    };

    await renameDevice('7', 'workstation');

    assert.equal(captured.options.method, 'PATCH');
    assert.match(captured.url, /\/auth\/devices\/7$/);
    assert.equal(captured.options.body, '{"name":"workstation"}');
    assert.equal(captured.options.headers['Content-Type'], 'application/json');
});

test('forgetting a device DELETEs its id', async () => {
    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return okResponse();
    };

    await revokeDevice('42');

    assert.equal(captured.options.method, 'DELETE');
    assert.match(captured.url, /\/auth\/devices\/42$/);
    assert.equal(captured.options.headers['X-Plexichat-Request'], '1');
});

test('a refused device change resolves {error} instead of throwing', async () => {
    globalThis.fetch = async () => ({
        status: 404,
        headers: { get: () => null },
        json: async () => ({ error: { code: 404, message: 'Device not found' } }),
    });

    const result = await revokeDevice('missing');

    assert.equal(result.error.code, 404);
    assert.match(result.error.message, /Device not found/);
});
