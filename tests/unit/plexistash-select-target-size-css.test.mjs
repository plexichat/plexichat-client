/**
 * WCAG 2.5.8 Target Size (Minimum) regression for the PlexiStash card
 * selection checkbox.
 *
 * `.plexistash-select` is the checkbox overlaid on every PlexiStash file
 * card. It was a bare 16x16 native checkbox positioned at 10px/10px inside a
 * card whose `.plexistash-file-main` button fills the whole card, so it
 * cannot claim the spacing exception: a 24px circle centred on the checkbox
 * always intersects the surrounding card button. Native checkboxes ignore
 * padding/border (Chromium clamps them to 0), so min-width/min-height would
 * only enlarge the widget itself and change the 16px visual size.
 *
 * The fix wraps the checkbox in a 24x24 `<label>` (`.plexistash-select-wrap`)
 * centred on the original position: the label is the pointer target and
 * forwards activation to the checkbox, while the checkbox keeps its 16x16
 * widget, accent colour and cursor. 6px offset + (24 - 16) / 2 = 10px, the
 * original top/left, so the resting appearance is unchanged.
 *
 * Tests inspect the stylesheet and the card builders as text only (scalar
 * assertions, no DOM deep-diff of any rendered structure).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const fileCardJs = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/file-card.js', import.meta.url),
    'utf8',
);
const domainItemsJs = readFileSync(
    new URL('../../src/js/suite/launcher/domain-items.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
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
    throw new Error(`unbalanced block for ${selector}`);
}

/** Declared length in px for one property, following a var() token if present. */
function declaredPx(block, property) {
    const match = new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`).exec(block);
    if (!match) return null;
    const raw = match[1].trim();
    const token = raw.match(/^var\((--[\w-]+)\)$/);
    if (token) {
        const tm = new RegExp(`${token[1]}:\\s*([\\d.]+)px\\s*;`).exec(tokens);
        return tm ? Number(tm[1]) : null;
    }
    const literal = raw.match(/^([\d.]+)px$/);
    return literal ? Number(literal[1]) : null;
}

const wrapRule = ruleFor(css, '.plexistash-select-wrap');
const selectRule = ruleFor(css, '.plexistash-select');

test('the 24px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('the selection checkbox target meets the 24x24 target-size floor', () => {
    const width = declaredPx(wrapRule, 'width');
    const height = declaredPx(wrapRule, 'height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px target width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px target height, got ${height}`);
    assert.match(wrapRule, /width:\s*var\(--space-6\)\s*;/,
        'width should reuse the existing --space-6 token');
    assert.match(wrapRule, /height:\s*var\(--space-6\)\s*;/,
        'height should reuse the existing --space-6 token');
});

test('the wrapper is a centred pointer target around the original position', () => {
    assert.match(wrapRule, /position:\s*absolute\s*;/, 'stays out of the card flow');
    assert.match(wrapRule, /top:\s*6px\s*;/, '6px + 4px centring = the original 10px offset');
    assert.match(wrapRule, /left:\s*6px\s*;/, '6px + 4px centring = the original 10px offset');
    assert.match(wrapRule, /z-index:\s*2\s*;/, 'still paints above the card button');
    assert.match(wrapRule, /display:\s*inline-flex\s*;/, 'centres the checkbox');
    assert.match(wrapRule, /align-items:\s*center\s*;/, 'centres the checkbox');
    assert.match(wrapRule, /justify-content:\s*center\s*;/, 'centres the checkbox');
    assert.match(wrapRule, /cursor:\s*pointer\s*;/, 'stays a pointer target');
});

test('the checkbox keeps its 16x16 visual size and native styling', () => {
    assert.equal(declaredPx(selectRule, 'width'), 16, 'visual width unchanged');
    assert.equal(declaredPx(selectRule, 'height'), 16, 'visual height unchanged');
    assert.match(selectRule, /accent-color:\s*var\(--accent\)\s*;/, 'accent ink unchanged');
    assert.match(selectRule, /cursor:\s*pointer\s*;/, 'checkbox stays clickable');
    assert.doesNotMatch(selectRule, /position:\s*absolute\s*;/,
        'the wrapper owns the positioning now');
});

test('both card builders wrap the checkbox in the hit-area label', () => {
    for (const [name, source] of [['file-card.js', fileCardJs], ['domain-items.js', domainItemsJs]]) {
        assert.match(source, /className = 'plexistash-select-wrap'/,
            `${name} must build the 24x24 wrapper`);
        assert.match(source, /\.appendChild\(checkbox\)/,
            `${name} must keep the checkbox inside the wrapper`);
    }
});
