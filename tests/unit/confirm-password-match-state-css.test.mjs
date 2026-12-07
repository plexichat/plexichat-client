/**
 * Static regression guard for the password-confirmation match/mismatch state.
 *
 * src/js/register.js validatePasswordMatch() toggles `.match` / `.mismatch` on
 * #confirm-password-group (a `.form-group`) as the user types. Those state
 * classes had no CSS rule in the committed tree; the only feedback was the
 * low-contrast `.hint` text swap, leaving the field chrome identical in both
 * states. This test reads inputs.css as text (scalar/string assertions only,
 * no happy-dom, no DOM deep-diff) and asserts the themed rules exist.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector written on its own line. */
function ruleFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced CSS block for ${selector}`);
}

test('matching confirmed password uses themed success ink', () => {
    const field = ruleFor('.form-group.match input');
    assert.match(field, /border-color:\s*var\(--success\)\s*;/,
        'match state must theme the field edge with --success');
    const hint = ruleFor('.form-group.match .hint');
    assert.match(hint, /color:\s*var\(--success\)\s*;/,
        'match hint must use --success ink, not bare --text-muted');
});

test('mismatched confirmed password uses themed error ink', () => {
    const field = ruleFor('.form-group.mismatch input');
    assert.match(field, /border-color:\s*var\(--error\)\s*;/,
        'mismatch state must theme the field edge with --error');
    const hint = ruleFor('.form-group.mismatch .hint');
    assert.match(hint, /color:\s*var\(--error\)\s*;/,
        'mismatch hint must use --error ink, not bare --text-muted');
});

test('state rules reuse existing tokens rather than bare colour literals', () => {
    const selectors = [
        '.form-group.match input',
        '.form-group.match .hint',
        '.form-group.mismatch input',
        '.form-group.mismatch .hint',
    ];
    for (const selector of selectors) {
        const body = ruleFor(selector);
        assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(body), false,
            `${selector} must not use a bare colour literal`);
    }
});
