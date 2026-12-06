/**
 * `.message-sticker` hover-scale transition -- motion-token consistency regression.
 *
 * `.message-sticker` in features/messages.css hard-coded
 * `transition: transform 0.2s ease;`, an exact duplicate of the `--transition`
 * motion token (`0.2s ease`) defined in base/variables.css. It now binds to
 * `var(--transition)`. Computed timing is unchanged, sticker geometry is
 * untouched, and the global prefers-reduced-motion guard in base/reset.css is
 * preserved.
 *
 * String/scalar stylesheet assertions only -- no happy-dom DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/features/messages.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('../../src/css/base/variables.css');
const reset = read('../../src/css/base/reset.css');
const SELECTOR = '.message-sticker';

function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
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

const sticker = ruleBody(css, SELECTOR);

test('the audited literal duplicated the --transition token (non-vacuity)', () => {
    assert.match(tokens, /--transition:\s*0\.2s ease\s*;/,
        '--transition is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(cssRaw, /transition:\s*transform 0\.2s ease\s*;/,
        'the hard-coded duplicate is gone from the stylesheet');
});

test('.message-sticker binds its transform tween to --transition', () => {
    assert.match(sticker, /transition:\s*transform\s+var\(--transition\)\s*;/,
        'transform uses the motion token');
    assert.equal((sticker.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(sticker, /\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
    assert.doesNotMatch(sticker, /\bcubic-bezier\s*\(/, 'no hard-coded easing on the rule');
});

test('computed timing and sticker geometry are preserved', () => {
    const m = /--transition:\s*([\d.]+)s\s+ease\s*;/.exec(tokens);
    assert.ok(m, '--transition must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.2, 'computed duration is still 0.2s');
    assert.match(sticker, /max-width:\s*160px\s*;/, 'max-width unchanged');
    assert.match(sticker, /max-height:\s*160px\s*;/, 'max-height unchanged');
    assert.match(sticker, /margin-top:\s*8px\s*;/, 'gutter unchanged');
    assert.match(sticker, /cursor:\s*pointer\s*;/, 'affordance unchanged');
    assert.match(css, /\.message-sticker:hover\s*\{[^}]*transform:\s*scale\(1\.05\)\s*;/,
        'hover scale is unchanged');
});

test('the global reduced-motion guard is intact', () => {
    assert.match(reset, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'blanket reduced-motion transition cancellation still present');
});
