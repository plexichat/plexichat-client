/**
 * Duration-token regression for the fixed version badge.
 *
 * `.version-badge` (components/cards.css) tweened `opacity` with the
 * hard-coded literal `0.2s ease`, which duplicates the `--transition: 0.2s
 * ease` token defined in base/variables.css. The literal is replaced by that
 * token; the computed timing (0.2s ease) is unchanged and the file's existing
 * prefers-reduced-motion guard is left intact.
 *
 * String/scalar stylesheet assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/components/cards.css', import.meta.url), 'utf8');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const SELECTOR = '.version-badge';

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

/** Body of the balanced block whose opening brace follows `at`. */
function blockAt(source, at) {
    const open = source.indexOf('{', at);
    assert.ok(open !== -1, 'expected an opening brace');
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

const badge = ruleBody(CSS, SELECTOR);

test('variables.css defines --transition at 0.2s ease', () => {
    assert.match(TOKENS, /--transition:\s*0\.2s\s+ease\s*;/,
        '--transition must be 0.2s ease');
});

test('the version badge uses the transition token, not a literal', () => {
    assert.match(badge, /transition:\s*opacity\s+var\(--transition\)\s*;/,
        'the badge must tween opacity with var(--transition)');
    assert.equal(/0\.2s\s+ease/.test(badge), false,
        'the hard-coded 0.2s ease literal must be gone');
});

test('computed timing and tweened property are preserved', () => {
    const m = /--transition:\s*([0-9.]+s)\s+ease\s*;/.exec(TOKENS);
    assert.ok(m, 'token must resolve to a duration and ease');
    assert.equal(m[1], '0.2s', 'computed duration is still 0.2s');
    assert.match(badge, /\bopacity\b/, 'the tweened property is unchanged');
});

test('the existing reduced-motion guard is intact', () => {
    const at = CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'a reduced-motion block must remain');
    const block = blockAt(CSS, at);
    assert.match(block,
        /\.status-indicator\.checking\s*\{[^}]*animation:\s*none\s*!important\s*;/,
        'the checking-pulse cancellation must remain');
});
