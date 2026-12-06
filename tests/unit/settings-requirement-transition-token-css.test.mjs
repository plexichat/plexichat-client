/**
 * Password-requirement transition -- motion-token consistency regression.
 *
 * `.requirement` in features/settings.css hard-coded
 * `transition: color 0.2s ease;`, an exact duplicate of the `--transition`
 * motion token (`0.2s ease`) defined in base/variables.css. The declaration
 * now binds to `var(--transition)`. Computed timing is unchanged and the
 * global prefers-reduced-motion cancellation in base/reset.css is untouched.
 *
 * String/scalar stylesheet assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const RESET = readFileSync(
    new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const SELECTOR = '.requirement';

/** Exact, brace-balanced declaration body for a selector (stripped of comments). */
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
            if (depth === 0) return source.slice(open + 1, i).replace(/\/\*[\s\S]*?\*\//g, '');
        }
    }
    assert.fail('unterminated block');
}

/** Brace-balanced block containing a marker (e.g. a media query). */
function blockAt(source, marker) {
    const at = source.indexOf(marker);
    assert.ok(at !== -1, `${marker} must remain`);
    const open = source.indexOf('{', at);
    assert.ok(open !== -1, `${marker} has no block`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open, i + 1);
        }
    }
    assert.fail('unterminated block');
}

const req = ruleBody(CSS, SELECTOR);

test('the audited literal duplicated the --transition token (non-vacuity)', () => {
    assert.match(TOKENS, /--transition:\s*0\.2s ease\s*;/,
        '--transition is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(CSS, /transition:\s*color 0\.2s ease\s*;/,
        'the hard-coded duplicate is gone from the stylesheet');
});

test('.requirement binds its colour tween to --transition', () => {
    assert.match(req, /transition:\s*color\s+var\(--transition\)\s*;/,
        'the colour tween uses the motion token');
    assert.equal((req.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(req, /\b(?:0\.2s|200ms|ease|cubic-bezier)\b/i,
        'no hard-coded duration or timing function remains on the rule');
});

test('computed timing and rule geometry are preserved', () => {
    const m = /--transition:\s*([\d.]+)s\s+ease\s*;/.exec(TOKENS);
    assert.ok(m, '--transition must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.2, 'computed duration is still 0.2s');
    assert.match(req, /display:\s*flex\b/, 'flex row unchanged');
    assert.match(req, /color:\s*var\(--error\)\s*;/, 'default error colour unchanged');
    assert.doesNotMatch(req, /!important/,
        'rule stays overridable by the global reduced-motion guard');
});

test('the global reduced-motion cancellation is intact', () => {
    const block = blockAt(RESET, 'prefers-reduced-motion');
    assert.match(block, /transition-duration:\s*0\.01ms\s*!important\s*;/,
        'global transition cancellation under reduced motion must remain');
});
