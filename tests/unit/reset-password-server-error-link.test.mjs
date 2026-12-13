// UX: reset-password server failures only wrote to the #error-message
// banner. Focus stayed on the re-enabled submit button and no field was
// identified as the one to fix (WCAG 3.3.1), unlike the mismatch path in
// the same file and the forgot-password email field. The confirm route
// attributes its errors: its only 401 is an invalid/expired token, a 400
// naming the token is a malformed one, and its only other 400 is a weak
// password -- so that field must be flagged, linked to the banner and
// focused, and the flag/link/banner must clear on edit or on retry. A
// network failure cannot be attributed to a field and must stay
// banner-only. Plain stubs + scalar/attribute assertions only; no
// happy-dom DOM deep-diff.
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

function fieldStub(value) {
    const listeners = Object.create(null);
    return Object.assign({
        value,
        focused: 0,
        focus() { this.focused += 1; },
        addEventListener(type, handler) {
            (listeners[type] ||= []).push(handler);
        },
        fireInput() {
            for (const handler of listeners.input || []) handler();
        },
    }, attrBag());
}

function harness() {
    const listeners = Object.create(null);
    const button = Object.assign({ disabled: false, textContent: 'Reset Password' }, attrBag());
    const form = Object.assign({
        addEventListener(type, handler) { listeners[type] = handler; },
    }, attrBag());
    const errorEl = Object.assign({ textContent: '' }, attrBag());
    const token = fieldStub('reset-token');
    token.setAttribute('aria-describedby', 'token-hint');
    const password = fieldStub('Str0ng!Pass');
    const confirm = fieldStub('Str0ng!Pass');
    const nodes = {
        'reset-password-form': form,
        'error-message': errorEl,
        'submit-btn': button,
        token,
        password,
        'confirm-password': confirm,
    };

    let response = { status: 401, json: async () => ({ error: { message: 'Authentication required' } }) };
    let reject = false;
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
        fetch: async () => {
            if (reject) throw new Error('offline');
            return response;
        },
    };
    runInNewContext(readFileSync(SCRIPT_URL, 'utf8'), sandbox);
    assert.equal(typeof listeners.submit, 'function', 'submit listener wired');
    return {
        button,
        errorEl,
        token,
        password,
        confirm,
        submit: () => listeners.submit({ preventDefault() {} }),
        setResponse: (r) => { response = r; reject = false; },
        setReject: () => { reject = true; },
    };
}

function describedByIds(el) {
    return (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
}

test('a 401 (invalid or expired token) flags, describes and focuses the token field', async () => {
    const h = harness();
    await h.submit();

    assert.equal(h.errorEl.textContent, 'Authentication required', 'server banner preserved');
    assert.equal(h.token.getAttribute('aria-invalid'), 'true', 'token field marked invalid');
    assert.deepEqual(describedByIds(h.token), ['token-hint', 'error-message'],
        'token field tied to the banner, preserving its existing hint');
    assert.equal(h.token.focused >= 1, true, 'focus moved to the token field');
    assert.equal(h.password.getAttribute('aria-invalid'), null, 'password field left clean');
    assert.equal(h.button.disabled, false, 'submit re-enabled after failure');

    h.token.value = 'fresh-token';
    h.token.fireInput();

    assert.equal(h.token.getAttribute('aria-invalid'), null, 'editing the token clears its flag');
    assert.deepEqual(describedByIds(h.token), ['token-hint'],
        'editing the token drops only the banner link, keeping the hint');
    assert.equal(h.errorEl.textContent, '', 'editing the token clears the stale banner');
});

test('a 400 naming the token flags the token field, not the password', async () => {
    const h = harness();
    h.setResponse({
        status: 400,
        json: async () => ({ error: { message: 'token exceeds maximum length of 512' } }),
    });
    await h.submit();

    assert.equal(h.token.getAttribute('aria-invalid'), 'true', 'malformed token field marked invalid');
    assert.equal(describedByIds(h.token).includes('error-message'), true, 'token tied to the banner');
    assert.equal(h.token.focused >= 1, true, 'focus moved to the token field');
    assert.equal(h.password.getAttribute('aria-invalid'), null, 'password field left clean');
});

test('a weak-password 400 flags, describes and focuses the password field', async () => {
    const h = harness();
    h.setResponse({
        status: 400,
        json: async () => ({ error: { message: 'Invalid request' } }),
    });
    await h.submit();

    assert.equal(h.password.getAttribute('aria-invalid'), 'true', 'password field marked invalid');
    assert.deepEqual(describedByIds(h.password), ['error-message'],
        'password field tied to the banner');
    assert.equal(h.password.focused >= 1, true, 'focus moved to the password field');
    assert.equal(h.token.getAttribute('aria-invalid'), null, 'token field left clean');

    h.password.value = 'An0ther!Pass';
    h.password.fireInput();

    assert.equal(h.password.getAttribute('aria-invalid'), null, 'editing the password clears its flag');
    assert.deepEqual(describedByIds(h.password), [], 'editing the password drops the banner link');
    assert.equal(h.errorEl.textContent, '', 'editing the password clears the stale banner');
});

test('a network failure stays banner-only and flags no field', async () => {
    const h = harness();
    h.setReject();
    await h.submit();

    assert.match(h.errorEl.textContent, /error occurred/i, 'network failure announced in the banner');
    assert.equal(h.token.getAttribute('aria-invalid'), null, 'token not misattributed on network failure');
    assert.equal(h.password.getAttribute('aria-invalid'), null, 'password not misattributed on network failure');
    assert.equal(h.token.focused, 0, 'focus not moved to the token field');
    assert.equal(h.password.focused, 0, 'focus not moved to the password field');
    assert.equal(h.button.disabled, false, 'submit re-enabled after failure');
});
