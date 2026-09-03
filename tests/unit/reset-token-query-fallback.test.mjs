import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Legacy reset links carry ?token=... in the query string. The page must
// still accept those (backwards compatibility), but scrub the token from
// the URL immediately after reading so it does not linger in history
// state or get re-shared (M4).

test('query-string token is accepted and scrubbed', async () => {
    const window = new Window({ url: 'https://host/reset-password.html?token=query-token-456' });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.location = window.location;
    globalThis.history = window.history;

    for (const id of ['token', 'reset-password-form', 'error-message', 'submit-btn']) {
        const el = window.document.createElement(id === 'token' ? 'input' : 'div');
        el.id = id;
        window.document.body.appendChild(el);
    }

    await import('../../src/js/reset-password-page.js');

    const input = window.document.getElementById('token');
    assert.equal(input.value, 'query-token-456');
    assert.ok(!window.location.href.includes('query-token-456'));
});
