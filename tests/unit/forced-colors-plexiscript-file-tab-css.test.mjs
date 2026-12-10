/**
 * Windows High Contrast / `forced-colors: active` active PlexiScript file-tab
 * regression.
 *
 * `.plexiscript-file-tab.active` marks the open file only with an author
 * fill (`#0f172a`) and a `box-shadow: inset 0 2px 0 var(--accent)` top edge;
 * the base rule keeps the same neutral 1px border on every tab.
 * forced-colors collapses author backgrounds to the system Canvas colour
 * and strips box-shadows, so the active tab becomes visually identical to
 * its siblings and the WCAG 1.4.1 top-edge cue disappears. plexiscript.css
 * now redraws the active tab with the Highlight / HighlightText system
 * colours plus a real 2px CanvasText top border inside a forced-colors
 * block, leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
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

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1,
        'expected a forced-colors media block in plexiscript.css');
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

const selector = '.plexiscript-file-tab.active';

test('normal-theme active tab is fill+shadow only with no surviving edge', () => {
    const active = ruleFor(css, selector);
    assert.equal(active.includes('background: #0f172a;'), true,
        'active tab relies on an author background fill');
    assert.equal(active.includes('box-shadow: inset 0 2px 0 var(--accent);'), true,
        'active tab relies on a box-shadow that forced-colors strips');
    assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(active), false,
        'active tab has no real border to survive forced-colors');
    assert.equal(/outline\s*:/.test(active), false,
        'active tab has no outline to survive forced-colors');
});

test('forced-colors redraws the active tab with system colours and a top edge', () => {
    const block = forcedColorsBlock(css);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active tab a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border-top:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a real 2px CanvasText top border keeps the top-edge cue on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base rule');
    assert.equal(
        /background:\s*#0f172a\s*;/.test(ruleFor(css, selector)),
        true,
        'the base rule still uses its original author fill',
    );
    assert.equal(
        ruleFor(css, selector).includes('box-shadow: inset 0 2px 0 var(--accent);'),
        true,
        'the base rule still carries its original inset top-edge shadow',
    );
});
