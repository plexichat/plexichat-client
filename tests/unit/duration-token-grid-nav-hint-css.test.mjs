/**
 * Duration-token regression for the Univer grid-navigation hint.
 *
 * `.plexisum-grid-host .plexisum-grid-nav-hint` tweened `opacity` with the
 * hard-coded literal `120ms`, which duplicates the `--dur-fast: 120ms` token
 * defined in base/variables.css. The literal is replaced by that token; the
 * duration (120ms) and the `ease` timing function are unchanged, and the
 * existing prefers-reduced-motion cancellation is left intact.
 *
 * String/scalar stylesheet assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const SELECTOR = '.plexisum-grid-host .plexisum-grid-nav-hint';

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

const hint = ruleBody(CSS, SELECTOR);

test('variables.css defines the fast duration token at 120ms', () => {
    assert.match(TOKENS, /--dur-fast:\s*120ms\s*;/, '--dur-fast must be 120ms');
});

test('the grid-navigation hint uses the duration token, not a literal', () => {
    assert.match(hint, /transition:\s*opacity\s+var\(--dur-fast\)\s+ease\s*;/,
        'the hint must tween opacity with var(--dur-fast) and ease');
    assert.equal(/120ms/.test(hint), false, 'the hard-coded 120ms literal must be gone');
});

test('computed timing is preserved', () => {
    const m = /--dur-fast:\s*(\d+)ms\s*;/.exec(TOKENS);
    assert.ok(m, 'token must resolve to a millisecond value');
    assert.equal(Number(m[1]), 120, 'computed duration is still 120ms');
    assert.match(hint, /\bease\b/, 'the ease timing function is unchanged');
});

test('the existing reduced-motion cancellation is intact', () => {
    const at = CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'a reduced-motion block must remain');
    const start = CSS.indexOf('{', at);
    let depth = 0;
    let end = -1;
    for (let i = start; i < CSS.length; i += 1) {
        if (CSS[i] === '{') depth += 1;
        else if (CSS[i] === '}') {
            depth -= 1;
            if (depth === 0) { end = i; break; }
        }
    }
    assert.ok(end !== -1, 'reduced-motion block must be balanced');
    const block = CSS.slice(start, end + 1);
    assert.match(block, /\.plexisum-grid-nav-hint\s*\{[^}]*transition:\s*none\s*;/,
        'the hint must still cancel its tween under reduced motion');
});
