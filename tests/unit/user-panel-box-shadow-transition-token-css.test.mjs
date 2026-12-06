/**
 * User-panel box-shadow transition -- motion-token consistency.
 *
 * layout/user-panel.css hard-coded `transition: box-shadow 0.15s ease;`, an
 * exact duplicate of `--transition-fast: 0.15s ease` in base/variables.css.
 * The declaration now uses `var(--transition-fast)`; the computed 0.15s
 * timing and the `ease` function are unchanged, and any existing
 * reduced-motion cancellation is left in place.
 *
 * String/scalar stylesheet assertions only -- no happy-dom DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../../src/css/layout/user-panel.css');
const TOKENS = read('../../src/css/base/variables.css');

const DECL_SOURCE = '^[ \\t]*transition:[ \\t]*box-shadow[ \\t]+var\\(--transition-fast\\);[ \\t]*$';

test('the audited literal duplicated --transition-fast (non-vacuity)', () => {
    assert.match(TOKENS, /--transition-fast:\s*0\.15s\s+ease\s*;/, 'token is 0.15s ease');
    assert.doesNotMatch(CSS, /box-shadow\s+0\.15s\s+ease\s*;/, 'hard-coded literal is gone');
});

test('box-shadow tween binds to --transition-fast', () => {
    const hits = CSS.match(new RegExp(DECL_SOURCE, 'gm')) || [];
    assert.equal(hits.length, 1, 'exactly one box-shadow tween, now token-backed');
    assert.doesNotMatch(hits[0], /\b\d+(?:\.\d+)?(?:ms|s)\b/i, 'no duration literal on the declaration');
});

test('computed timing and easing are preserved', () => {
    const m = /--transition-fast:\s*([0-9.]+)s\s+(ease)\s*;/.exec(TOKENS);
    assert.ok(m, 'token must resolve to seconds + easing');
    assert.equal(Number(m[1]), 0.15, 'computed duration is still 0.15s');
    assert.equal(m[2], 'ease', 'computed easing is still ease');
});

test('reduced-motion cancellation is untouched', () => {
    const at = CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    if (at === -1) {
        assert.doesNotMatch(CSS, /prefers-reduced-motion/, 'no reduced-motion rule was added or removed');
        return;
    }
    const open = CSS.indexOf('{', at);
    let depth = 0;
    let end = -1;
    for (let i = open; i < CSS.length; i += 1) {
        if (CSS[i] === '{') depth += 1;
        else if (CSS[i] === '}') {
            depth -= 1;
            if (depth === 0) { end = i; break; }
        }
    }
    assert.notEqual(end, -1, 'reduced-motion block must be balanced');
    assert.match(
        CSS.slice(open, end + 1),
        /transition:\s*none|animation:\s*none/,
        'reduced-motion users still get animations/transitions cancelled',
    );
});
