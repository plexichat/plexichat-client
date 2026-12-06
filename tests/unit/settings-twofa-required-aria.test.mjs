// WCAG 3.3.2 / 4.1.2 regression: the Settings 2FA confirm and disable forms
// contain natively `required` controls that did not expose requiredness to
// assistive technology via aria-required="true". Scalar source-attribute
// assertions only -- no happy-dom DOM instantiation or deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

/** Source text of the first input carrying the given id. */
function fieldInput(src, id) {
    const m = src.match(new RegExp('<input\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
    return m ? m[0] : '';
}

const FIELDS = ['2fa-confirm-code', 'disable-2fa-password', 'disable-2fa-code'];

for (const id of FIELDS) {
    test(id + ' keeps its native required attribute', () => {
        const input = fieldInput(SRC, id);
        assert.ok(input, 'expected #' + id + ' in src/settings.html');
        assert.match(input, /\brequired(?=\s|\/>|>)/i, 'field must remain natively required');
    });

    test(id + ' exposes requiredness to assistive tech', () => {
        const input = fieldInput(SRC, id);
        assert.match(input, /\baria-required\s*=\s*"true"/i,
            'a natively required field must also carry aria-required="true"');
    });

    test(id + ' has exactly one aria-required attribute', () => {
        const input = fieldInput(SRC, id);
        assert.equal((input.match(/\baria-required\s*=/gi) || []).length, 1,
            'exactly one aria-required attribute must be present');
    });
}

test('the 2FA requiredness fix preserves field contracts', () => {
    const confirm = fieldInput(SRC, '2fa-confirm-code');
    const password = fieldInput(SRC, 'disable-2fa-password');
    const code = fieldInput(SRC, 'disable-2fa-code');
    assert.match(confirm, /type="text"/, 'confirm code stays a text input');
    assert.match(confirm, /autocomplete="one-time-code"/, 'confirm code autocomplete preserved');
    assert.match(password, /type="password"/, 'password stays a password input');
    assert.match(password, /autocomplete="current-password"/, 'password autocomplete preserved');
    assert.match(code, /autocomplete="one-time-code"/, 'disable code autocomplete preserved');
});
