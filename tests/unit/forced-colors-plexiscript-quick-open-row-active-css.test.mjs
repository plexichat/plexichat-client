/**
 * Windows High Contrast / `forced-colors: active` PlexiScript quick-open
 * active-row regression.
 *
 * `.plexiscript-quick-open-row` rows are the file options of the quick-open
 * palette. Both implementations (quick-open.js and the recency-aware
 * quick-open-palette.js) keep `.active` on the arrow-key-selected row and
 * mirror it to `aria-selected`, while focus stays in the combobox. The active
 * row is marked only by an author `--accent-soft` fill plus an inset
 * box-shadow bar: forced-colors collapses the fill to Canvas and forces
 * box-shadow to none, so the keyboard cursor becomes visually identical to
 * every sibling while Enter still opens the file.
 *
 * plexiscript.css now redraws the active row with a system-colour outline
 * inside a forced-colors block, leaving the normal theme untouched.
 *
 * Tests inspect the stylesheet and module sources as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const quickOpenJs = readFileSync(
    new URL('../../src/js/plexiscript/quick-open.js', import.meta.url),
    'utf8',
);
const paletteJs = readFileSync(
    new URL('../../src/js/plexiscript/quick-open-palette.js', import.meta.url),
    'utf8',
);

const selector = '.plexiscript-quick-open-row.active';
const ariaSelector = ".plexiscript-quick-open-row[aria-selected='true']";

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

test('normal-theme active row relies on author colours plus a stripped shadow', () => {
    const base = ruleFor(css, '.plexiscript-quick-open-row');
    const active = ruleFor(css, selector);

    assert.equal(base.includes('border: 0;'), true,
        'the base row has no real border to survive forced-colors');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the idle row carries no outline');
    assert.equal(/box-shadow:\s*inset 3px 0 0 var\(--accent/.test(active), true,
        'the shape cue is a box-shadow, which forced-colors forces to none');
    assert.equal(/\boutline\s*:/.test(active), false,
        'the normal-theme active row must stay untouched by the redraw');
});

test('forced-colors redraws the active row with a system-colour outline', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(block.includes(ariaSelector), true,
        'aria-selected mirrors the active row and must be redrawn too');
    assert.equal(/outline:\s*2px solid Highlight\s*;/.test(block), true,
        'a Highlight edge marks the selected row on a uniform Canvas');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the edge must stay inside the row so the list scrollport cannot clip it');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(block.includes(':hover'), false,
        'hover must not share the redraw or active would be indistinguishable again');
});

test('both quick-open implementations keep .active and aria-selected in sync', () => {
    for (const [name, source, indexExpr] of [
        ['quick-open.js', quickOpenJs, 'i === activeIndex'],
        ['quick-open-palette.js', paletteJs, 'index === activeIndex'],
    ]) {
        assert.equal(source.includes(
            `row.className = 'plexiscript-quick-open-row' + (${indexExpr} ? ' active' : '');`,
        ), true, `${name} marks the initial active row`);
        assert.equal(source.includes(
            `row.setAttribute('aria-selected', ${indexExpr} ? 'true' : 'false');`,
        ), true, `${name} mirrors the initial active row to aria-selected`);
        assert.equal(source.includes("row.classList.toggle('active', active);"), true,
            `${name} moves .active as the arrow keys move`);
        assert.equal(source.includes(
            "row.setAttribute('aria-selected', active ? 'true' : 'false');",
        ), true, `${name} refreshes the aria-selected mirror`);
    }
});
