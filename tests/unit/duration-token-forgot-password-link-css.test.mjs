/**
 * Duration-token regression for the forgot-password link.
 *
 * `.forgot-password-link` tweened `color` with the hard-coded literal
 * `0.15s ease`, which duplicates the `--transition-fast: 0.15s ease` token
 * defined in base/variables.css. The literal is replaced by that token; the
 * computed timing (0.15s ease) and the global reduced-motion cancellation are
 * unchanged. No local reduced-motion guard existed for this selector, so none
 * was removed.
 *
 * String/scalar stylesheet assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const RESET = readFileSync(
    new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const SELECTOR = '.forgot-password-link';

/** Exact, brace-balanced declaration body for a selector. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

const link = ruleBody(CSS, SELECTOR);

test('variables.css defines --transition-fast at 0.15s ease', () => {
    assert.match(TOKENS, /--transition-fast:\s*0\.15s\s+ease\s*;/,
        '--transition-fast must be 0.15s ease');
});

test('the forgot-password link uses the duration token, not a literal', () => {
    assert.match(link, /transition:\s*color\s+var\(--transition-fast\)\s*;/,
        'the link must tween color with var(--transition-fast)');
    assert.equal(/0\.15s/.test(link), false,
        'the hard-coded 0.15s literal must be gone from this rule');
    assert.equal(/\bease\b/.test(link), false,
        'the easing is supplied by the token, not repeated here');
});

test('computed timing is preserved', () => {
    const m = /--transition-fast:\s*([\d.]+)s\s+(ease)\s*;/.exec(TOKENS);
    assert.ok(m, 'token must resolve to a seconds value and a timing function');
    assert.equal(Number(m[1]), 0.15, 'computed duration is still 0.15s');
    assert.equal(m[2], 'ease', 'the ease timing function is unchanged');
});

test('the global reduced-motion cancellation is intact', () => {
    const at = RESET.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'reset.css must retain its reduced-motion block');
    const block = RESET.slice(at);
    assert.match(block, /transition-duration:\s*0\.01ms\s+!important\s*;/,
        'the global transition clamp must remain');
});
