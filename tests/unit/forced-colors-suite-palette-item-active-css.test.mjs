/**
 * Windows High Contrast / `forced-colors: active` PlexiSuite command-palette
 * active-option regression.
 *
 * `.suite-palette-item` rows are the options of the suite-wide command
 * palette rendered by src/js/suite/shared/command-palette.js. syncActive()
 * toggles `.active` on the arrow-key-selected option and mirrors it to
 * `aria-selected`. The active row is marked by an author background, a border
 * colour and an inset box-shadow bar: forced-colors collapses author
 * backgrounds/border colours to the Canvas/CanvasText system pair and forces
 * box-shadow to none, so the keyboard cursor becomes visually identical to
 * every sibling while Enter still runs the command.
 *
 * suite-shell.css now redraws the active option with a system-colour outline
 * inside a forced-colors block, leaving the normal theme untouched.
 *
 * Tests inspect the stylesheet and module source as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/suite/shared/command-palette.js', import.meta.url),
    'utf8',
);

const selector = '.suite-palette-item.active';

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

test('normal-theme active option relies on author colours plus a stripped shadow', () => {
    const base = ruleFor(css, '.suite-palette-item');
    const active = ruleFor(css, selector);

    assert.equal(base.includes('border: 1px solid transparent;'), true,
        'the base row has only a transparent border to survive forced-colors');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the idle row carries no outline');
    assert.equal(/box-shadow:\s*inset 3px 0 0 var\(--accent/.test(active), true,
        'the shape cue is a box-shadow, which forced-colors forces to none');
    assert.equal(/\boutline\s*:/.test(active), false,
        'the normal-theme active row must stay untouched by the redraw');
});

test('forced-colors redraws the active option with a system-colour outline', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(block.includes(".suite-palette-item[aria-selected='true']"), true,
        'aria-selected mirrors the active row and must be redrawn too');
    assert.equal(/outline:\s*2px solid Highlight\s*;/.test(block), true,
        'a Highlight edge marks the selected option on a uniform Canvas');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the edge must stay inside the row so the list scrollport cannot clip it');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(block.includes(':hover'), false,
        'hover must not share the redraw or active would be indistinguishable again');
});

test('the visual state mirrors arrow-key selection, which Enter accepts', () => {
    assert.equal(js.includes("option.classList.toggle('active', selected);"), true,
        'syncActive() toggles .active on the keyboard-selected option');
    assert.equal(js.includes("option.setAttribute('aria-selected', selected ? 'true' : 'false');"), true,
        'the active state is mirrored to aria-selected');
    assert.equal(js.includes("input.setAttribute('aria-activedescendant', option.id);"), true,
        'the combobox points at the visually selected option');
});
