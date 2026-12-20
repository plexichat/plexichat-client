/**
 * Windows High Contrast / `forced-colors: active` notification unread-dot
 * regression.
 *
 * `.notification-item.unread::after` is the 6px dot that marks an unread row
 * in the notification dropdown. It is painted only with an author background
 * (`var(--accent-ink)`) and has no border or outline. forced-colors collapses
 * that fill to the system Canvas colour, so the dot disappears against the row
 * and the unread state is left to the bolder title alone. header.css now
 * redraws the marker with a Highlight fill and a CanvasText edge inside a
 * forced-colors block, keeping the 6px footprint (and therefore the existing
 * centring) with border-box sizing. Normal theming is untouched.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no
 * DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url),
    'utf8',
);
const MARKER = '@media (forced-colors: active)';
const selector = '.notification-item.unread::after';

/** Brace-balanced body of the block that opens at `from` (index of `{`). */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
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

/** Declaration body for an exact selector prelude (first match, grouped-safe). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    return blockBody(source, match.index + match[0].length - 1);
}

/** Body of the forced-colors block that mentions `sel`, or fail. */
function forcedColorsBlockFor(source, sel) {
    let from = 0;
    for (;;) {
        const at = source.indexOf(MARKER, from);
        assert.notEqual(at, -1, `no forced-colors block covers ${sel}`);
        const body = blockBody(source, at);
        if (body.includes(sel)) return { body, start: at };
        from = at + MARKER.length;
    }
}

test('normal-theme unread dot is an author fill with no surviving edge', () => {
    const base = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--accent-ink\)\s*;/.test(base), true,
        'the unread dot relies on the author accent-ink fill');
    assert.equal(/\bborder(-(top|right|bottom|left))?\s*:/.test(base), false,
        'the unread dot has no real border to survive forced-colors');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the unread dot has no outline to survive forced-colors');
});

test('forced-colors redraws the unread dot with a system fill and edge', () => {
    const { body } = forcedColorsBlockFor(css, selector);
    assert.equal(/background:\s*Highlight\s*;/.test(body), true,
        'Highlight gives the unread dot a distinguishable system-colour fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(body), true,
        'a CanvasText edge keeps the dot visible on a uniform Canvas');
    assert.equal(/box-sizing:\s*border-box\s*;/.test(body), true,
        'border-box keeps the 6px footprint the -3px centring offset assumes');
    assert.equal(body.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const { start } = forcedColorsBlockFor(css, selector);
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(start > baseIndex, true,
        'the forced-colors block must come after the base rule so it wins the cascade');
    assert.equal(/background:\s*var\(--accent-ink\)\s*;/.test(ruleFor(css, selector)), true,
        'the base rule still uses its original theme token');
});
