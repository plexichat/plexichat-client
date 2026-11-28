// UX-23: the forgot-password request form must expose an accessible in-flight
// state, ignore re-entrant submits, and announce HTTP failures instead of
// silently resetting the form. Plain stubs + scalar/attribute assertions only;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const SCRIPT_URL = new URL('../../src/js/forgot-password-page.js', import.meta.url);
const HTML_URL = new URL('../../src/forgot-password.html', import.meta.url);

function attrBag() {
    const attrs = Object.create(null);
    return {
        attrs,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        removeAttribute(k) { delete attrs[k]; },
    };
}

function harness() {
    const listeners = Object.create(null);
    const button = Object.assign({ disabled: false, textContent: 'Send Reset Token' }, attrBag());
    const form = Object.assign({
        resets: 0,
        reset() { this.resets += 1; },
        addEventListener(type, handler) { listeners[type] = handler; },
    }, attrBag());
    const errorEl = { textContent: '' };
    const successEl = { textContent: '' };
    const nodes = {
        'forgot-password-form': form,
        'error-message': errorEl,
        'success-message': successEl,
        'submit-btn': button,
        email: { value: 'user@example.com' },
    };

    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    const sandbox = {
        document: { getElementById: (id) => nodes[id] ?? null },
        window: {
            location: { origin: 'https://host', href: 'https://host/forgot-password.html' },
            PLEXICHAT_CONFIG: {},
            PlexiAPI: null,
        },
        localStorage: { getItem: () => null },
        URL,
        URLSearchParams,
        JSON,
        fetch: async () => { calls += 1; return gate; },
    };
    runInNewContext(readFileSync(SCRIPT_URL, 'utf8'), sandbox);
    assert.equal(typeof listeners.submit, 'function', 'submit listener wired');
    return {
        button,
        form,
        errorEl,
        successEl,
        submit: (event = { preventDefault() {} }) => listeners.submit(event),
        settle: (value) => release(value),
        get calls() { return calls; },
    };
}

function tick() {
    return new Promise((resolve) => { setImmediate(resolve); });
}

function assertCleared(h) {
    assert.equal(h.button.disabled, false, 'button re-enabled on every outcome');
    assert.equal(h.button.getAttribute('aria-busy'), null, 'button aria-busy cleared');
    assert.equal(h.form.getAttribute('aria-busy'), null, 'form aria-busy cleared');
    assert.equal(h.button.textContent, 'Send Reset Token', 'original label restored');
}

test('forgot-password submit is busy in flight, ignores re-entry and announces HTTP failure', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();

    assert.equal(h.calls, 1, 'one request started');
    assert.equal(h.button.disabled, true, 'button disabled in flight');
    assert.equal(h.button.getAttribute('aria-busy'), 'true', 'button aria-busy in flight');
    assert.equal(h.form.getAttribute('aria-busy'), 'true', 'form aria-busy in flight');
    assert.equal(h.button.textContent, 'Sending...', 'visible busy label');

    // Enter in a field dispatches submit even while the button is disabled.
    await h.submit();
    assert.equal(h.calls, 1, 're-entrant submit ignored while in flight');

    h.settle({ ok: false });
    await pending;

    assert.match(h.errorEl.textContent, /try again later/i, 'HTTP failure announced');
    assert.equal(h.successEl.textContent, '', 'no false success notice');
    assert.equal(h.form.resets, 0, 'failed submission must not silently reset the form');
    assertCleared(h);
});

test('forgot-password success still resets the form and clears the busy state', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();
    h.settle({ ok: true });
    await pending;

    assert.match(h.successEl.textContent, /reset token has been sent/);
    assert.equal(h.errorEl.textContent, '', 'no stale error');
    assert.equal(h.form.resets, 1, 'successful request resets the form');
    assertCleared(h);
});

test('forgot-password network rejection announces an error and clears the busy state', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();
    h.settle(Promise.reject(new Error('offline')));
    await pending;

    assert.match(h.errorEl.textContent, /error occurred/i);
    assert.equal(h.form.resets, 0);
    assertCleared(h);
});

test('the failure message is an announced alert region', () => {
    const html = readFileSync(HTML_URL, 'utf8');
    const tag = html.match(/<div\b[^>]*\bid="error-message"[^>]*>/i);
    assert.ok(tag, 'forgot-password.html defines #error-message');
    assert.match(tag[0], /\brole\s*=\s*["']alert["']/i, '#error-message is role=alert');
});
