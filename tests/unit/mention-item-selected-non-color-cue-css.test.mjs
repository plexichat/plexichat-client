/**
 * WCAG 1.4.1 (Use of Color) regression for the @mention suggestion dropdown's
 * highlighted row.
 *
 * `src/js/mentions.js` toggles `.selected` on the active suggestion row and
 * mirrors it to `aria-selected` / `aria-activedescendant` for assistive tech,
 * but visually the highlight was carried only by `background: var(--accent)`
 * plus `color: white`. Hover paints a different fill, yet neither state has a
 * shape cue, so a colour-blind or greyscale sighted reader could not tell
 * which row the arrow keys had highlighted.
 *
 * The fix adds an inset left bar via box-shadow on `.mention-item.selected`:
 * a persistent shape cue independent of hue. The accent fill is untouched;
 * the ink was later switched from literal white to the canonical
 * on-accent token for AA (see the contrast regression test). This test
 * reads the stylesheet as text only (scalar/boolean assertions, no DOM
 * or deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/mentions.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/mentions.js', import.meta.url),
    'utf8',
);

const CUE = 'box-shadow: inset 3px 0 0 var(--color-primary-contrast, #fff)';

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
    throw new Error(`${selector} not found in mentions.css`);
}

/** Body of the `.mention-item.selected` rule that actually marks the highlight. */
function accentSelectedRule() {
    const marker = '.mention-item.selected {';
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        const open = css.indexOf('{', at);
        const close = css.indexOf('}', open);
        const body = css.slice(open + 1, close);
        if (body.includes('var(--accent)')) return body;
    }
    throw new Error('accent .mention-item.selected rule not found');
}

test('highlighted mention keeps its accent fill and AA ink', () => {
    const sel = accentSelectedRule();
    assert.equal(sel.includes('background: var(--accent)'), true,
        'the accent fill must stay untouched');
    // Was literal white (1.69:1-2.92:1 on --accent in every theme); the
    // on-accent ink now clears AA -- see
    // mention-selected-accent-ink-contrast-css.test.mjs.
    assert.equal(sel.includes('color: var(--color-primary-contrast)'), true,
        'the ink must be the canonical on-accent token, not literal white');
    assert.equal(sel.includes('color: white'), false,
        'literal white must not return');
});

test('highlighted mention exposes an inset left bar as a non-colour cue', () => {
    const sel = accentSelectedRule();
    assert.equal(sel.includes(CUE), true,
        'a 3px inset bar marks the highlighted row by shape, not hue');
});

test('the bar is scoped to the selected row only', () => {
    assert.equal(ruleFor('.mention-item').includes('box-shadow'), false,
        'idle suggestion rows must carry no bar');
    const occurrences = css.split(CUE).length - 1;
    assert.equal(occurrences, 1,
        'exactly one mention rule carries the bar (the selected row)');
});

test('the cue is a normal-theme declaration and JS keeps the state semantic', () => {
    assert.equal(css.indexOf(CUE) !== -1, true, 'cue lives in the normal theme');
    assert.match(js, /classList\.toggle\('selected', isSelected\)/,
        'JS still toggles the selected class on the highlighted row');
    assert.match(js, /setAttribute\('aria-selected', isSelected \? 'true' : 'false'\)/,
        'the visual state still mirrors aria-selected');
});
