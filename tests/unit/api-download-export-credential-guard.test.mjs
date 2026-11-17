// Regression: downloadDataExport() computes a safe fetch plan via prepareFetch()
// and MUST consume that plan (prepared.headers / prepared.credentials). Sending
// the original credentialed headers with credentials:"include" to a cross-origin
// API base would leak the bearer token, the X-API-Access-Token mirror and the
// site's cookies to a different origin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://app.example/index.html' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

localStorage.clear();
sessionStorage.clear();

const { state } = await import('../../src/js/api/state.js');
const { downloadDataExport } = await import('../../src/js/api/users.js');

function responseDouble() {
    return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        blob: async () => new Blob(['{}'], { type: 'application/json' }),
    };
}

test('a cross-origin export target never receives credentials or auth headers', async () => {
    state.baseUrl = 'https://evil.example/api/v1';
    state.token = 'secret-bearer';
    state.accessToken = 'secret-mirror';

    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return responseDouble();
    };

    const result = await downloadDataExport('12345');
    assert.equal(result.error, undefined, 'the download itself should succeed');

    assert.match(captured.url, /^https:\/\/evil\.example\//);
    assert.equal(
        captured.options.credentials,
        'omit',
        'cookies must not be sent to a cross-origin export target',
    );
    assert.equal(captured.options.headers.Authorization, undefined);
    assert.equal(captured.options.headers['X-API-Access-Token'], undefined);
    assert.equal(
        captured.options.headers.Accept,
        '*/*',
        'non-credential headers must be preserved',
    );
});

test('a same-origin export target keeps its credentials (no functional regression)', async () => {
    state.baseUrl = 'https://app.example/api/v1';
    state.token = 'secret-bearer';
    state.accessToken = 'secret-mirror';

    let captured = null;
    globalThis.fetch = async (url, options) => {
        captured = { url, options };
        return responseDouble();
    };

    await downloadDataExport('12345');

    assert.match(captured.url, /^https:\/\/app\.example\//);
    assert.equal(captured.options.credentials, 'include');
    assert.equal(captured.options.headers.Authorization, 'Bearer secret-bearer');
    assert.equal(captured.options.headers['X-API-Access-Token'], 'secret-mirror');
});
