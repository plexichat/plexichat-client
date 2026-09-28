// Pins the contract of api/core.js request(), which every PlexiAPI wrapper
// resolves through:
//
//   * it RESOLVES with {error} when the transport fails; it never rejects, so
//     callers that inspect `.error` are enough and the "handles {error} but not
//     a throw" sites around the client are not leaking failures;
//   * a multipart / raw body (FormData, Blob, URLSearchParams) reaches fetch
//     untouched, because JSON.stringify() serialized a FormData to "{}" and
//     dropped the upload, and the browser has to set the multipart boundary
//     itself (so the JSON content type must not be forced on);
//   * an ordinary object body is still JSON-encoded with the JSON content type.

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
const { uploadAvatar } = await import('../../src/js/api/media.js');
const { createEmoji } = await import('../../src/js/api/servers.js');

/** A minimal successful fetch response for the request() pipeline. */
function okResponse() {
    return {
        status: 200,
        headers: { get: () => null },
        json: async () => ({ success: true }),
    };
}

test('a transport failure resolves {error} instead of rejecting', async () => {
    globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'));

    let result;
    await assert.doesNotReject(async () => {
        result = await request('PUT', '/channels/1/messages/2/reactions/x');
    }, 'request() must not reject on a failed fetch');

    assert.equal(result.error.code, 0);
    assert.match(result.error.message, /Failed to fetch/);
});

test('a FormData body reaches fetch untouched', async () => {
    let captured = null;
    globalThis.fetch = async (_url, options) => {
        captured = options;
        return okResponse();
    };

    const form = new FormData();
    form.append('name', 'wave');
    const result = await request('POST', '/servers/1/emojis', form, true);

    assert.equal(captured.body, form, 'the FormData is sent as-is, not stringified');
    assert.equal(
        captured.headers['Content-Type'],
        undefined,
        'the browser must pick the multipart boundary, so no JSON content type',
    );
    assert.deepEqual(result, { success: true });
});

test('an ordinary object body is still JSON-encoded', async () => {
    let captured = null;
    globalThis.fetch = async (_url, options) => {
        captured = options;
        return okResponse();
    };

    await request('PATCH', '/servers/1/emojis/2', { name: 'wave' });

    assert.equal(captured.body, '{"name":"wave"}');
    assert.equal(captured.headers['Content-Type'], 'application/json');
});

// The upload wrappers used to run their own fetch with hand-written auth
// headers, which skipped the shared pipeline (silent 401 refresh, error
// normalisation, cache invalidation). They now go through requestUpload().
test('an avatar upload goes through the shared request pipeline', async () => {
    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return okResponse();
    };

    await uploadAvatar(new Blob(['x'], { type: 'image/png' }));

    assert.equal(captured.options.method, 'POST');
    assert.match(captured.url, /\/users\/@me\/avatar$/);
    assert.ok(captured.options.body instanceof FormData);
    assert.equal(captured.options.headers['X-Plexichat-Request'], '1');
    assert.equal(captured.options.headers['Content-Type'], undefined);
});

test('an emoji upload goes through the shared request pipeline', async () => {
    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return okResponse();
    };

    await createEmoji(7, 'wave', new Blob(['x'], { type: 'image/png' }));

    assert.equal(captured.options.method, 'POST');
    assert.match(captured.url, /\/servers\/7\/emojis$/);
    assert.ok(captured.options.body instanceof FormData);
    assert.equal(captured.options.headers['Content-Type'], undefined);
});

test('an upload transport failure resolves {error}', async () => {
    globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'));

    let result;
    await assert.doesNotReject(async () => {
        result = await uploadAvatar(new Blob(['x']));
    });

    assert.equal(result.error.code, 0);
});
