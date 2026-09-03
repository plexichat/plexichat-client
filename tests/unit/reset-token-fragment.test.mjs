import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// The reset-password page reads the token from the URL fragment
// (#token=...) FIRST — a fragment never reaches the server, so it stays
// out of access logs, proxy logs, and Referer headers — then scrubs the
// location so the token does not persist in the visible URL (M4).

test('token is read from the fragment and the URL is scrubbed', async () => {
    const window = new Window({ url: 'https://host/reset-password.html#token=frag-token-123' });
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
    assert.equal(input.value, 'frag-token-123');
    const url = window.location.href;
    assert.ok(!url.includes('frag-token-123'), `token should be scrubbed from URL: ${url}`);
});
