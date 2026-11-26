/**
 * Validated-field invalid-state regression (WCAG 1.4.1 - Use of Color).
 *
 * `.pcx-vfield.is-invalid .pcx-vfield-control` used to flag a failing field
 * only with a red border (`border-color: var(--danger)`), identical in shape
 * to a valid control. Unlike the `.form-group input[aria-invalid='true']`
 * rule in inputs.css, the pcx-vfield variant carried no dashed outline, so an
 * invalid control in a validated (non-settings) form was not perceivable
 * without colour.
 *
 * The red border token is left intact; this asserts only the added shape cue.
 * Tests read the stylesheet as text (string/boolean only, no DOM/deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/validated-fields.css', import.meta.url),
    'utf8',
);

/** Declaration body for the grouped invalid-state rule (brace-balanced). */
function invalidRuleBody() {
    const m = /\.pcx-vfield\.is-invalid \.pcx-vfield-control,[\s\S]*?\{([\s\S]*?)\}/m.exec(css);
    assert.ok(m, 'expected the grouped pcx-vfield invalid-state rule in validated-fields.css');
    return m[1];
}

test('invalid state keeps its original themed error border', () => {
    assert.match(invalidRuleBody(), /border-color:\s*var\(--danger\)\s*;/,
        'keep the existing themed error border');
});

test('invalid state carries a dashed non-colour shape cue', () => {
    const body = invalidRuleBody();
    assert.match(body, /outline:\s*1px dashed var\(--danger\)\s*;/,
        'a dashed outline makes the invalid state perceivable without colour');
    assert.match(body, /outline-offset:\s*1px\s*;/,
        'offset keeps the outline clear of the field edge');
});

test('both invalid selectors are covered', () => {
    assert.equal(css.includes('.pcx-vfield.is-invalid .pcx-vfield-control,'), true,
        'the .is-invalid class selector must be covered');
    assert.equal(css.includes(".pcx-vfield-control[aria-invalid='true'] {"), true,
        'the aria-invalid attribute selector must be covered');
});

test('valid and focused controls do not carry the dashed invalid outline', () => {
    const base = /\.pcx-vfield-control \{([\s\S]*?)\}/.exec(css);
    assert.ok(base, 'expected the resting control rule');
    assert.equal(/outline\s*:/.test(base[1]), false,
        'the resting control must not carry an outline');

    const focus = /\.pcx-vfield-control:focus-visible \{([\s\S]*?)\}/.exec(css);
    assert.ok(focus, 'expected the focus-visible rule');
    assert.match(focus[1], /outline:\s*none\s*;/,
        'focus still uses the box-shadow ring, not the dashed invalid outline');
    assert.match(focus[1], /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'the focus ring itself must stay intact');
});
