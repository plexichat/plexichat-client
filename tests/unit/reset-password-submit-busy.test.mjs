// UX-90: reset-password's async submit disabled the button and swapped its
// label but never set aria-busy, so assistive tech could not tell work was in
// flight. Plain stubs + scalar/attribute assertions only; no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const SCRIPT_URL = new URL('../../src/js/reset-password-page.js', import.meta.url);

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
    const button = Object.assign({ disabled: false, textContent: 'Reset Password' }, attrBag());
    const form = Object.assign({
        addEventListener(type, handler) { listeners[type] = handler; },
    }, attrBag());
    const errorEl = Object.assign({ textContent: '' }, attrBag());
    const tokenField = { value: 'reset-token' };
    const passwordField = { value: 'Str0ng!Pass' };
    const confirmField = Object.assign({
        value: 'Str0ng!Pass',
        focused: 0,
        focus() { this.focused += 1; },
    }, attrBag());
    const nodes = {
        'reset-password-form': form,
        'error-message': errorEl,
        'submit-btn': button,
        token: tokenField,
        password: passwordField,
        'confirm-password': confirmField,
    };

    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    const sandbox = {
        document: {
            getElementById: (id) => nodes[id] ?? null,
            querySelectorAll: () => [],
        },
        window: {
            location: {
                origin: 'https://host',
                href: 'https://host/reset-password.html',
                hash: '',
                search: '',
                pathname: '/reset-password.html',
            },
            history: { replaceState() {} },
            PLEXICHAT_CONFIG: {},
        },
        localStorage: { getItem: () => null },
        URL,
        URLSearchParams,
        JSON,
        alert: () => {},
        fetch: async () => { calls += 1; return gate; },
    };
    runInNewContext(readFileSync(SCRIPT_URL, 'utf8'), sandbox);
    assert.equal(typeof listeners.submit, 'function', 'submit listener wired');
    return {
        button,
        form,
        errorEl,
        submit: (event = { preventDefault() {} }) => listeners.submit(event),
        settle: (value) => release(value),
        get calls() { return calls; },
    };
}

function tick() {
    return new Promise((resolve) => { setImmediate(resolve); });
}

test('reset-password submit exposes aria-busy on button and form in flight', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();

    assert.equal(h.calls, 1, 'one request started');
    assert.equal(h.button.disabled, true, 'button disabled in flight');
    assert.equal(h.button.getAttribute('aria-busy'), 'true', 'button aria-busy in flight');
    assert.equal(h.form.getAttribute('aria-busy'), 'true', 'form aria-busy in flight');
    assert.equal(h.button.textContent, 'Resetting...', 'visible busy label');

    h.settle({ json: async () => ({ error: { message: 'bad token' } }) });
    await pending;

    assert.equal(h.errorEl.textContent, 'bad token', 'server error surfaced');
    assert.equal(h.button.disabled, false, 'button re-enabled after settle');
    assert.equal(h.button.getAttribute('aria-busy'), null, 'button aria-busy cleared');
    assert.equal(h.form.getAttribute('aria-busy'), null, 'form aria-busy cleared');
    assert.equal(h.button.textContent, 'Reset Password', 'original label restored');
});

test('reset-password clears aria-busy after a network rejection', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();

    assert.equal(h.button.getAttribute('aria-busy'), 'true', 'busy set before fetch');
    assert.equal(h.form.getAttribute('aria-busy'), 'true', 'form busy before fetch');

    h.settle(Promise.reject(new Error('offline')));
    await pending;

    assert.equal(h.button.disabled, false, 'button re-enabled on error');
    assert.equal(h.button.getAttribute('aria-busy'), null, 'button aria-busy cleared on error');
    assert.equal(h.form.getAttribute('aria-busy'), null, 'form aria-busy cleared on error');
    assert.match(h.errorEl.textContent, /error occurred/i, 'network error announced');
});
