// Regression: respondToInteraction() carries a one-time bot interaction token
// in the request path (/applications/interactions/{token}/callback). request()
// logs the endpoint on network errors, retries, 429s and auth refusals, so
// safeLogEndpoint() must mask that segment too — otherwise the credential is
// echoed to every script/extension in the page (CWE-532). Scalar/string
// assertions only; no DOM diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });

const { safeLogEndpoint } = await import('../../src/js/api/core.js');

const INTERACTION_TOKEN = 'interaction_sec_9cE1fZ2vN7qR4tY8uI0oP3aS';

test('interaction token in callback path is masked before logging', () => {
    const logged = safeLogEndpoint(`/applications/interactions/${INTERACTION_TOKEN}/callback`);
    assert.equal(logged.includes(INTERACTION_TOKEN), false, 'raw interaction token leaked into log string');
    assert.equal(logged, '/applications/interactions/[REDACTED]/callback');
});

test('interaction token is masked even with query and fragment present', () => {
    const logged = safeLogEndpoint(`/applications/interactions/${INTERACTION_TOKEN}/callback?wait=true#frag`);
    assert.equal(logged.includes(INTERACTION_TOKEN), false, 'raw interaction token leaked into log string');
    assert.equal(logged, '/applications/interactions/[REDACTED]/callback');
});
