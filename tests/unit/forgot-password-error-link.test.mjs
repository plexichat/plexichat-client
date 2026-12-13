// UX: forgot-password announced failures only through the role=alert banner.
// The email field -- the one control the user can correct -- was never marked
// invalid, tied to that banner via aria-describedby, or focused, so a
// keyboard/screen-reader user stayed on the re-enabled submit button with no
// identified field to fix (WCAG 3.3.1; reset-password mismatch and register
// field errors already do this). The flag/link must also clear when the user
// edits the address or retries, instead of going stale. Plain stubs +
// scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const SCRIPT_URL = new URL('../../src/js/forgot-password-page.js', import.meta.url);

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
    const emailListeners = Object.create(null);
    const email = Object.assign({
        value: 'user@example.com',
        focused: 0,
        focus() { this.focused += 1; },
        addEventListener(type, handler) { emailListeners[type] = handler; },
    }, attrBag());
    email.setAttribute('aria-describedby', 'email-hint');
    const nodes = {
        'forgot-password-form': form,
        'error-message': errorEl,
        'success-message': successEl,
        'submit-btn': button,
        email,
    };

    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let mode = 'gate';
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
        fetch: async () => {
            calls += 1;
            if (mode === 'ok') return { ok: true };
            if (mode === 'reject') throw new Error('offline');
            return gate;
        },
    };
    runInNewContext(readFileSync(SCRIPT_URL, 'utf8'), sandbox);
    assert.equal(typeof listeners.submit, 'function', 'submit listener wired');
    return {
        button,
        form,
        errorEl,
        successEl,
        email,
        submit: (event = { preventDefault() {} }) => listeners.submit(event),
        editEmail: (value) => {
            email.value = value;
            assert.equal(typeof emailListeners.input, 'function', 'email input listener wired');
            emailListeners.input();
        },
        settle: (value) => release(value),
        setMode: (m) => { mode = m; },
        get calls() { return calls; },
    };
}

function tick() {
    return new Promise((resolve) => { setImmediate(resolve); });
}

test('forgot-password HTTP failure flags, describes and focuses the email field', async () => {
    const h = harness();
    const pending = h.submit();
    await tick();
    // Re-entrant submit in flight stays fenced.
    await h.submit();
    assert.equal(h.calls, 1, 're-entrant submit ignored while in flight');

    h.settle({ ok: false });
    await pending;

    assert.match(h.errorEl.textContent, /try again later/i, 'HTTP failure announced');
    assert.equal(h.email.getAttribute('aria-invalid'), 'true', 'email field marked invalid');
    assert.match(
        h.email.getAttribute('aria-describedby') || '',
        /(?:^|\s)error-message(?:\s|$)/,
        'email field tied to the error banner',
    );
    assert.match(
        h.email.getAttribute('aria-describedby') || '',
        /(?:^|\s)email-hint(?:\s|$)/,
        'pre-existing describedby token preserved',
    );
    assert.equal(h.email.focused >= 1, true, 'focus moved to the field to correct');
    assert.equal(h.button.disabled, false, 'button re-enabled after failure');
});

test('editing the flagged email clears the invalid flag, error link and banner', async () => {
    const h = harness();
    h.setMode('reject');
    await h.submit();

    assert.equal(h.email.getAttribute('aria-invalid'), 'true', 'network failure flags the field');
    assert.notEqual(h.errorEl.textContent, '', 'network failure announced');

    h.editEmail('corrected@example.com');

    assert.equal(h.email.getAttribute('aria-invalid'), null, 'aria-invalid cleared on correction');
    assert.equal(
        (h.email.getAttribute('aria-describedby') || '').split(/\s+/).includes('error-message'),
        false,
        'stale error link dropped on correction',
    );
    assert.equal(
        (h.email.getAttribute('aria-describedby') || '').split(/\s+/).includes('email-hint'),
        true,
        'pre-existing describedby token kept',
    );
    assert.equal(h.errorEl.textContent, '', 'stale error banner cleared on correction');
});

test('a successful retry after failure leaves the email field unflagged', async () => {
    const h = harness();
    h.setMode('gate');
    const pending = h.submit();
    await tick();
    h.settle({ ok: false });
    await pending;
    assert.equal(h.email.getAttribute('aria-invalid'), 'true', 'first attempt flagged the field');

    h.setMode('ok');
    await h.submit();

    assert.match(h.successEl.textContent, /reset token has been sent/, 'retry succeeded');
    assert.equal(h.errorEl.textContent, '', 'no stale error after retry');
    assert.equal(h.email.getAttribute('aria-invalid'), null, 'no stale aria-invalid after retry');
    assert.equal(
        (h.email.getAttribute('aria-describedby') || '').split(/\s+/).includes('error-message'),
        false,
        'no stale error link after retry',
    );
    assert.equal(h.calls, 2, 'retry made exactly one more request');
});
