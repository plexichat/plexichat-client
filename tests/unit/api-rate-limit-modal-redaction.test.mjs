// Regression: a 429 on a credential-bearing path (/webhooks/{id}/{token},
// /features/push/tokens/{token}) used to hand the raw endpoint to
// window.showRateLimitModal(), which rendered it into the error dialog DOM.
// When no X-RateLimit-Bucket header was present, the endpoint was echoed a
// second time as the bucket fallback. Both fields must be masked before they
// leave the API layer. Scalar/string assertions only — no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });

const { _notifyRateLimit } = await import('../../src/js/api/core.js');

const WEBHOOK_TOKEN = 'wh_sec_9cE1fZ2vN7qR4tY8uI0oP3aS';
const PUSH_TOKEN = 'push-secret-abc123XYZ';

function notify(endpoint) {
    let payload = null;
    window.showRateLimitModal = (info) => { payload = info; };
    const response = { headers: { get: () => null } };
    _notifyRateLimit(endpoint, response, 5);
    return payload;
}

test('rate-limit modal masks webhook token in endpoint and bucket fallback', () => {
    const payload = notify(`/webhooks/42/${WEBHOOK_TOKEN}?wait=true`);
    assert.ok(payload, 'modal was not invoked');
    assert.equal(payload.endpoint.includes(WEBHOOK_TOKEN), false, 'raw webhook token leaked into modal endpoint');
    assert.equal(String(payload.bucket).includes(WEBHOOK_TOKEN), false, 'raw webhook token leaked into modal bucket');
    assert.equal(payload.endpoint, '/webhooks/42/[REDACTED]');
});

test('rate-limit modal masks push token in endpoint and bucket fallback', () => {
    const payload = notify(`/features/push/tokens/${encodeURIComponent(PUSH_TOKEN)}`);
    assert.ok(payload, 'modal was not invoked');
    assert.equal(JSON.stringify(payload).includes(PUSH_TOKEN), false, 'raw push token leaked into modal payload');
    assert.equal(payload.endpoint, '/features/push/tokens/[REDACTED]');
});

test('no rate-limit modal call passes a raw endpoint', () => {
    const source = readFileSync(new URL('../../src/js/api/core.js', import.meta.url), 'utf8');
    const offenders = [];
    source.split('\n').forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        if (/showRateLimitModal\s*\(\s*\{\s*endpoint\s*,/.test(line)) offenders.push(`${i + 1}: ${line.trim()}`);
    });
    assert.deepEqual(offenders, [], `raw endpoint passed to modal:\n${offenders.join('\n')}`);
});
