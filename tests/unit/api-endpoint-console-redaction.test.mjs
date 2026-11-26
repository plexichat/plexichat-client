// Regression: request() logged the raw endpoint on network errors, retries,
// 429s and auth refusals. Webhook test executions put a one-time webhook token
// in that path (/webhooks/{id}/{token}), and push unregistration puts a push
// token at /features/push/tokens/{token}. Echoing it handed the secret to any
// script/extension in the page (CWE-532). Every endpoint log must now route
// through safeLogEndpoint(), which strips query/fragment and masks the
// credential-bearing segment. Scalar/string assertions only — no DOM diffs.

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

const { safeLogEndpoint } = await import('../../src/js/api/core.js');

const WEBHOOK_TOKEN = 'wh_sec_9cE1fZ2vN7qR4tY8uI0oP3aS';
const PUSH_TOKEN = 'push-secret-abc123XYZ';

test('webhook token in request path is masked before logging', () => {
    const logged = safeLogEndpoint(`/webhooks/42/${WEBHOOK_TOKEN}?wait=true`);
    assert.equal(logged.includes(WEBHOOK_TOKEN), false, 'raw webhook token leaked into log string');
    assert.equal(logged, '/webhooks/42/[REDACTED]');
});

test('push token and query/fragment are masked before logging', () => {
    const logged = safeLogEndpoint(`/features/push/tokens/${encodeURIComponent(PUSH_TOKEN)}?x=1#frag`);
    assert.equal(logged.includes(PUSH_TOKEN), false, 'raw push token leaked into log string');
    assert.equal(logged, '/features/push/tokens/[REDACTED]');
});

test('no console call in core.js logs a raw endpoint', () => {
    const source = readFileSync(new URL('../../src/js/api/core.js', import.meta.url), 'utf8');
    const offenders = [];
    source.split('\n').forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        if (/console\.(log|warn|error|debug)\s*\(/.test(line)
            && /\$\{endpoint\}/.test(line)
            && !/safeLogEndpoint\(endpoint\)/.test(line)) {
            offenders.push(`${i + 1}: ${line.trim()}`);
        }
    });
    assert.deepEqual(offenders, [], `raw endpoint logged:\n${offenders.join('\n')}`);
});
