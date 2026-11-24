/**
 * Windows High Contrast / `forced-colors: active` notification-badge regression.
 *
 * `.notification-badge` is the global notification-count pill in app.html,
 * updated by src/js/notifications.js. Its separation from the underlying
 * avatar/icon comes only from an author background (`--error`); the base rule
 * has no border and no outline. In forced-colors mode author backgrounds
 * collapse to the system Canvas colour, so the pill boundary vanishes and the
 * count floats indistinguishably over the page. badges.css now draws a
 * CanvasText edge inside a forced-colors block, leaving the normal theme alone.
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

const selector = '.notification-badge';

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

/** Body of the forced-colors media block that covers `sel`. */
function forcedColorsBlockFor(source, sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = source.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = source.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('normal-theme notification badge has no edge of its own', () => {
    const badge = ruleFor(css, selector);

    assert.equal(/background:\s*var\(--error\)\s*;/.test(badge), true,
        'the pill relies on an author error fill for its separation');
    assert.equal(/(^|[^-;{])border(-(top|right|bottom|left))?\s*:/.test(badge), false,
        'there is no real border on the badge to survive forced-colors');
    assert.equal(/outline\s*:/.test(badge), false,
        'there is no outline on the badge to survive forced-colors');
});

test('forced-colors redraws the notification badge with a system-colour edge', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the pill distinct when the fill collapses');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const baseIndex = css.indexOf(`${selector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'a forced-colors block must come after the base badge rule');

    const badge = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--error\)\s*;/.test(badge), true,
        'the base badge still uses its original theme token for the fill');
    assert.equal(/(^|[^-;{])border(-(top|right|bottom|left))?\s*:/.test(badge), false,
        'the base badge gained no border');
});
