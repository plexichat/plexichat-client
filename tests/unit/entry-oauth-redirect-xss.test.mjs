// Open-redirect and XSS regression for the OAuth callback entry point.
// `redirect_uri` arrives from the query string (and from storage) and is sent
// to the server, which echoes it into a Location header. Before the URL gate,
// ?redirect_uri=javascript:... / //evil.example / data:text/html,... reached
// the server verbatim and could bounce the user to an attacker page or execute
// script. The callback must normalize it to a same-origin target first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
const FALLBACK = `${ORIGIN}/oauth-callback.html`;

/**
 * Run the callback once with the given URL-param/storage values and return the
 * JSON body the callback POSTed, plus the status element's rendered markup.
 */
async function runCallback({ redirectUri, storedRedirect, provider = 'google', serverMessage } = {}) {
    const params = new URLSearchParams({ code: 'c', state: 's', provider });
    if (redirectUri !== undefined) params.set('redirect_uri', redirectUri);
    const window = new Window({ url: `${ORIGIN}/oauth-callback.html?${params}` });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.location = window.location;
    globalThis.localStorage = window.localStorage;
    globalThis.sessionStorage = window.sessionStorage;
    globalThis.Notification = class {};
    if (storedRedirect !== undefined) window.localStorage.setItem('plexichat_oauth_redirect_uri', storedRedirect);

    const statusEl = window.document.createElement('div');
    statusEl.id = 'oauth-status';
    window.document.body.appendChild(statusEl);

    let body = null;
    globalThis.fetch = async (_url, options) => {
        try { body = JSON.parse(options.body); } catch { /* not JSON */ }
        return {
            json: async () => serverMessage || { token: 'test-token' },
        };
    };

    const cacheBust = `?case=${encodeURIComponent(String(redirectUri))}:${encodeURIComponent(String(storedRedirect))}:${Math.random()}`;
    await import(`../../src/js/entry-oauth-callback.js${cacheBust}`);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    return { body, statusEl, window };
}

const ATTACKS = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/phish',
    '/\\evil.example/phish',
    '\\/evil.example/phish',
    'https://evil.example/phish',
    'https://user@evil.example/phish',
    '  //evil.example/phish  ',
];

test('every malicious redirect_uri is replaced by a same-origin fallback', async () => {
    for (const attack of ATTACKS) {
        const { body } = await runCallback({ redirectUri: attack });
        assert.ok(body, `no callback request captured for ${attack}`);
        assert.equal(body.redirect_uri, FALLBACK, attack);
        assert.doesNotMatch(body.redirect_uri, /javascript:|data:|evil\.example/i, attack);
    }
});

test('a stored malicious redirect_uri is also rejected', async () => {
    const { body } = await runCallback({ storedRedirect: 'javascript:alert(1)' });
    assert.ok(body);
    assert.equal(body.redirect_uri, FALLBACK);
});

test('a legitimate same-origin redirect_uri is preserved', async () => {
    const { body } = await runCallback({ redirectUri: '/app.html?next=/settings' });
    assert.ok(body);
    assert.equal(body.redirect_uri, '/app.html?next=/settings');
});

test('a same-origin absolute redirect_uri is preserved', async () => {
    const { body } = await runCallback({ redirectUri: `${ORIGIN}/app.html` });
    assert.ok(body);
    // Normalized to a same-origin path by resolveSafeNavigationTarget.
    assert.equal(body.redirect_uri, '/app.html');
});

test('server error text containing HTML is rendered as text, never markup', async () => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const { statusEl, window } = await runCallback({
        serverMessage: { error: { message: payload } },
    });
    assert.equal(statusEl.textContent.includes(payload), true);
    assert.equal(statusEl.querySelector('img'), null, 'no injected element may be created');
    assert.equal(window.__xss, undefined);
});
