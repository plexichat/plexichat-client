// UX onboarding-flow: the reset-password page disabled its submit button while
// the reset POST was in flight, but Enter in a field still fires submit, so a
// second submit sent a duplicate reset request whose error could paint over a
// reset that was succeeding. The forgot-password and register pages already
// guard this re-entry case; reset-password must too. Plain stubs +
// scalar/attribute assertions only; no happy-dom DOM deep-diff.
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

function harness(confirmValue = 'Str0ng!Pass') {
    const listeners = Object.create(null);
    const button = Object.assign({ disabled: false, textContent: 'Reset Password' }, attrBag());
    const form = Object.assign({
        addEventListener(type, handler) { listeners[type] = handler; },
    }, attrBag());
    const errorEl = Object.assign({ textContent: '' }, attrBag());
    const tokenField = { value: 'reset-token' };
    const passwordField = Object.assign({ value: 'Str0ng!Pass' }, attrBag());
    passwordField.addEventListener = () => {};
    const confirmField = Object.assign({
        value: confirmValue,
        focused: 0,
        focus() { this.focused += 1; },
        addEventListener() {},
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
        errorEl,
        submit: (event = { preventDefault() {} }) => listeners.submit(event),
        settle: (value) => release(value),
        get calls() { return calls; },
    };
}

function tick() {
    return new Promise((resolve) => { setImmediate(resolve); });
}

test('reset-password ignores a re-entrant submit while the reset is in flight', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();

    assert.equal(h.calls, 1, 'one reset request started');
    assert.equal(h.button.disabled, true, 'button disabled in flight');

    // Enter in a field dispatches submit even while the button is disabled.
    // Do not await it: if the guard is missing it is a second in-flight
    // request parked on the same gate, and awaiting it would deadlock
    // instead of failing the assertion below.
    const reentrant = h.submit();
    await tick();
    assert.equal(h.calls, 1, 're-entrant submit ignored while in flight');
    assert.equal(h.button.disabled, true, 'still in flight after the ignored submit');

    h.settle({ json: async () => ({ error: { message: 'bad token' } }) });
    await pending;
    await reentrant;

    assert.equal(h.errorEl.textContent, 'bad token', 'server error surfaced once');
    assert.equal(h.button.disabled, false, 'button re-enabled after settle');

    // The guard must not wedge the form: a fresh attempt after settle submits.
    await h.submit();
    assert.equal(h.calls, 2, 'a submit after settle goes through again');
});

test('reset-password mismatch feedback is not blocked by the re-entry guard', async () => {
    const h = harness('Different1!');
    // Button starts enabled, so the guard must let the mismatch path run.
    await h.submit();
    assert.equal(h.calls, 0, 'mismatch never reaches the request');
    assert.equal(h.errorEl.textContent, 'Passwords do not match.', 'mismatch reported');
    assert.equal(h.button.disabled, false, 'mismatch leaves the button enabled');

    await h.submit();
    assert.equal(h.calls, 0, 'repeated mismatch submit still makes no request');
    assert.equal(h.errorEl.textContent, 'Passwords do not match.', 'mismatch reported again');
});
