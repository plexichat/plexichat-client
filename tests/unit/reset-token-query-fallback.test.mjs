import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// M4: reset tokens arrive ONLY via the URL fragment (#token=...). A fragment
// is never sent to the server, so it stays out of access/proxy logs and
// Referer headers. The legacy ?token= query variant is deliberately NOT read
// — query strings hit the server on every request and leak into browser
// history and "link copied" shares. After reading, the URL is scrubbed so the
// token does not persist in history state.

async function loadPage(url) {
    const window = new Window({ url });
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
    return window;
}

test('token is read from the fragment and the URL is scrubbed', async () => {
    const window = await loadPage(
        'https://host/reset-password.html#token=fragment-token-123',
    );
    const input = window.document.getElementById('token');
    assert.equal(input.value, 'fragment-token-123');
    assert.ok(!window.location.href.includes('fragment-token-123'));
});

test('query-string token is NOT read (fragment-only by design)', async () => {
    const window = await loadPage(
        'https://host/reset-password.html?token=query-token-456',
    );
    const input = window.document.getElementById('token');
    assert.equal(input.value, '', '?token= must not be read or prefilled');
});