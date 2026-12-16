/**
 * .plexiboard-sync-fill width tween -- motion-token consistency regression.
 *
 * In features/artifacts.css the sync progress fill hard-coded
 * `transition: width 0.2s ease;`, an exact duplicate of the `--transition:
 * 0.2s ease` motion token in base/variables.css. It now binds to
 * var(--transition). Computed timing (0.2s ease) and the global
 * prefers-reduced-motion clamp in base/reset.css are unchanged.
 *
 * String/scalar stylesheet assertions only -- no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/features/artifacts.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('../../src/css/base/variables.css');
const reset = read('../../src/css/base/reset.css');
const SELECTOR = '.plexiboard-sync-fill';

/** Brace-balanced declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found`);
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

const fill = ruleBody(css, SELECTOR);

test('the audited literal duplicated the --transition token (non-vacuity)', () => {
    assert.match(tokens, /--transition:\s*0\.2s\s+ease\s*;/,
        '--transition is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(cssRaw, /transition:\s*width\s+0\.2s\s+ease\s*;/,
        'the hard-coded duplicate is gone from the stylesheet');
});

test('sync-fill width tween binds to --transition', () => {
    assert.match(fill, /transition:\s*width\s+var\(--transition\)\s*;/,
        'width tween uses the motion token');
    assert.equal((fill.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(fill, /\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
    assert.doesNotMatch(fill, /\bcubic-bezier\s*\(/, 'no hard-coded easing on the rule');
});

test('computed timing and fill geometry are preserved', () => {
    const m = /--transition:\s*([\d.]+)s\s+ease\s*;/.exec(tokens);
    assert.ok(m, '--transition must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.2, 'computed duration is still 0.2s');
    assert.match(fill, /height:\s*100%\s*;/, 'fill height unchanged');
    assert.match(fill, /background:\s*#b78bff\s*;/, 'default fill colour unchanged');
    assert.match(css, /\.plexiboard-sync-status\[data-connection="live"\]\s+\.plexiboard-sync-fill\s*\{[^}]*background:\s*#29d99b\s*;/,
        'live status colour unchanged');
    assert.match(css, /\.plexiboard-sync-status\[data-connection="offline"\]\s+\.plexiboard-sync-fill\s*\{[^}]*background:\s*var\(--danger-hover\)\s*;/,
        'offline status colour is the --danger-hover token (see plexiboard-sync-offline-danger-fill-css)');
});

test('the global reduced-motion guard is intact', () => {
    assert.match(reset, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'blanket reduced-motion transition cancellation still present');
});
