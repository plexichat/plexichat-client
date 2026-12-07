/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSuite global command
 * palette's keyboard-selected row (`.suite-palette-item.active`), rendered by
 * src/js/suite/shared/command-palette.js.
 *
 * syncActive() toggles `.active` on the current option and mirrors it to
 * `aria-selected`. Before this fix the `.active` rule was grouped with
 * `:hover`: both set only `border-color` and `background`, while the base row
 * keeps a neutral `1px solid transparent` border. A greyscale / colour-blind
 * reader could not tell which command was active -- and the active row was
 * byte-identical to whichever row the mouse happened to hover.
 *
 * The fix pins an inset left bar (box-shadow) on the active row: a shape cue
 * that survives hue loss. All original colour tokens are untouched. Scalar
 * text/attribute assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);
const paletteJs = readFileSync(
    new URL('../../src/js/suite/shared/command-palette.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in suite-shell.css`);
}

/** Body of the grouped rule that styles both .active and :hover. */
function groupedRule() {
    const marker = '.suite-palette-item.active,\n.suite-palette-item:hover {';
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, 'grouped active/hover rule must remain');
    const open = css.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced grouped rule');
}

test('base palette row keeps its neutral border and transparent fill', () => {
    const base = ruleFor('.suite-palette-item');
    assert.equal(base.includes('border: 1px solid transparent;'), true,
        'the base border must stay identical on every row');
    assert.equal(base.includes('background: transparent;'), true,
        'the base fill must stay untouched');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle row carries no shape cue');
});

test('active and hover still share their original colour tokens', () => {
    const grouped = groupedRule();
    assert.equal(grouped.includes('border-color: var(--border);'), true,
        'the original border-colour token must stay');
    assert.equal(grouped.includes('background: var(--surface-hover);'), true,
        'the original hover fill must stay');
    assert.equal(/\b(font-weight|content|transform)\s*:/.test(grouped), false,
        'no non-colour cue was smuggled into the shared colour rule');
});

test('active row carries an inset left bar as a non-colour cue', () => {
    assert.match(
        ruleFor('.suite-palette-item.active'),
        /box-shadow:\s*inset 3px 0 0 var\(--accent/,
        'the persistent selection must be marked by shape, not hue alone',
    );
});

test('cue is shape-only and exclusive to the active state', () => {
    const active = ruleFor('.suite-palette-item.active');
    assert.equal(/font-weight\s*:/.test(active), false,
        'font weight must not be repurposed as the cue');
    assert.equal(/content\s*:/.test(active), false,
        'the cue must be a shape, not injected glyph text');
    assert.equal(/\.suite-palette-item\.active\s*::(before|after)/.test(css), false,
        'no pseudo-element cue should duplicate the bar');
    assert.equal(ruleFor('.suite-palette-item').includes('inset 3px 0 0'), false,
        'an inactive row must not carry the bar');
});

test('JS still toggles .active and mirrors aria-selected per option', () => {
    assert.equal(paletteJs.includes("option.classList.toggle('active', selected);"), true);
    assert.equal(paletteJs.includes("option.setAttribute('aria-selected', selected ? 'true' : 'false');"), true);
    assert.equal(paletteJs.includes("input.setAttribute('aria-activedescendant', option.id);"), true);
});
