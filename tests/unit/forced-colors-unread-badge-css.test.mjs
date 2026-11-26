/**
 * Windows High Contrast / `forced-colors: active` unread-count badge regression.
 *
 * `.unread-count-badge` is the per-channel unread pill rendered by
 * src/js/unread-badge-memo.js. Its separation from the channel row comes only
 * from an author background (`--accent`) and a decorative `box-shadow`; the
 * base rule has no border or outline. In forced-colors mode author backgrounds
 * collapse to the system Canvas colour and box-shadows are dropped, so the
 * pill boundary vanishes and the count floats indistinguishably in the row.
 * badges.css now draws a CanvasText edge inside a forced-colors block, leaving
 * the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no
 * DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/badges.css', import.meta.url),
    'utf8',
);

const selector = '.unread-count-badge';

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1,
        'expected a forced-colors media block in badges.css');
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

test('normal-theme unread badge has no edge of its own', () => {
    const badge = ruleFor(css, selector);

    assert.equal(/background:\s*var\(--accent\)\s*;/.test(badge), true,
        'the pill relies on an author background token for its separation');
    assert.equal(/box-shadow\s*:/.test(badge), true,
        'the pill relies on a decorative box-shadow for its separation');
    assert.equal(/(^|[^-;{])border(-(top|right|bottom|left))?\s*:/.test(badge), false,
        'there is no real border on the badge to survive forced-colors');
    assert.equal(/outline\s*:/.test(badge), false,
        'there is no outline on the badge to survive forced-colors');
});

test('forced-colors redraws the unread badge with a system-colour edge', () => {
    const block = forcedColorsBlock(css);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the pill distinct when the fill collapses');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base badge rule');

    const badge = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(badge), true,
        'the base badge still uses its original theme token for the fill');
    assert.equal(/box-shadow\s*:/.test(badge), true,
        'the base badge still has its original box-shadow');
});
