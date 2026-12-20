/**
 * Windows High Contrast / `forced-colors: active` context-menu hover feedback.
 *
 * `.context-menu-item:hover` and `.context-menu-item:active` mark the row
 * under the pointer / being pressed only with an author background
 * (`--bg-hover` / `--bg-tertiary`). forced-colors repaints every author
 * background to the system Canvas colour, so the hovered row becomes
 * visually identical to an idle one even though hover also moves the roving
 * selection and real focus onto it (context-menu.js mouseenter handler).
 * context-menu.css now draws an inset CanvasText outline for those states
 * inside its forced-colors block, before the focus-visible ring so keyboard
 * focus keeps its wider offset. Normal theming is untouched.
 *
 * Stylesheet text only: scalar/boolean assertions, no DOM and no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/context-menu.css', import.meta.url),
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

/** Body of the context menu's `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const marker = '@media (forced-colors: active)';
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, 'expected a forced-colors media block');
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

test('normal-theme hover and press cues are author backgrounds only', () => {
    const hover = ruleFor(css, '.context-menu-item:hover');
    assert.match(hover, /background:\s*var\(--bg-hover\)\s*;/,
        'hover relies on an author background token forced-colors repaints');
    assert.equal(/\boutline\s*:/.test(hover), false,
        'the hover rule has no outline to survive forced-colors');

    const active = ruleFor(css, '.context-menu-item:active');
    assert.match(active, /background:\s*var\(--bg-tertiary\)\s*;/,
        'press relies on an author background token forced-colors repaints');
    assert.equal(/\boutline\s*:/.test(active), false,
        'the press rule has no outline to survive forced-colors');
});

test('forced-colors outlines hovered and pressed rows with a system colour', () => {
    const block = forcedColorsBlock(css);

    assert.match(
        block,
        /\.context-menu-item:hover,\s*\.context-menu-item:active\s*\{[^}]*outline:\s*1px solid CanvasText\s*;/,
        'hover and press need a real system-colour edge once backgrounds are forced',
    );
    assert.match(
        block,
        /\.context-menu-item:hover,\s*\.context-menu-item:active\s*\{[^}]*outline-offset:\s*-1px\s*;/,
        'the inset offset keeps the edge inside the scrollport and row box',
    );
    assert.equal(block.includes('var(--'), false,
        'author tokens collapse in forced-colors and must not be relied on');
});

test('the keyboard focus ring is declared after the hover edge so it wins', () => {
    const block = forcedColorsBlock(css);
    const hover = block.indexOf('.context-menu-item:hover');
    const focus = block.indexOf('.context-menu-item:focus-visible');

    assert.notEqual(hover, -1, 'hover fallback is inside the forced-colors block');
    assert.notEqual(focus, -1, 'focus fallback is inside the forced-colors block');
    assert.equal(focus > hover, true,
        'equal specificity means the later focus-visible rule overrides hover');
});
