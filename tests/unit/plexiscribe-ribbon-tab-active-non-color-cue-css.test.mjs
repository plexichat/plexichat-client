/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiScribe ribbon tab strip.
 *
 * `wireRibbonActions()` in src/js/plexiscribe/toolbar/actions.js toggles
 * `.active` on the selected ribbon tab and mirrors it to `aria-selected`. The
 * base rule sets `border-bottom: 2px solid transparent` at font-weight 500,
 * and the `.active` rule changed only `color` and `border-bottom-color` to the
 * accent token: the label text is identical in either state, so the active
 * tab was distinguishable by colour alone. A greyscale / colour-blind sighted
 * reader could not tell which ribbon tab was open (aria-selected only aids
 * assistive tech).
 *
 * The fix bolds the active tab label (font-weight: 700), a non-colour,
 * typographic cue already used by the PlexiStash tab chips. All original
 * colour tokens are untouched. Scalar string/attribute assertions only -- no
 * DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/actions.js', import.meta.url),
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
    throw new Error(`${selector} not found in plexiscribe.css`);
}

test('active ribbon tab keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor('.plexiscribe-ribbon-tab.active');
    assert.equal(active.includes('color: var(--accent);'), true,
        'the accent ink must stay untouched');
    assert.equal(active.includes('border-bottom-color: var(--accent);'), true,
        'the accent underline colour must stay untouched');
});

test('base underline is transparent and the idle label weight is unchanged', () => {
    const base = ruleFor('.plexiscribe-ribbon-tab');
    assert.equal(base.includes('border-bottom: 2px solid transparent;'), true,
        'the underline is present in both states; only its colour changed');
    assert.equal(base.includes('font-weight: 500;'), true,
        'the idle label weight stays at 500');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle tab carries no shape cue');
});

test('active tab bolds its label as a non-colour cue', () => {
    const active = ruleFor('.plexiscribe-ribbon-tab.active');
    assert.equal(active.includes('font-weight: 700;'), true,
        'a bold label marks the active tab without relying on hue');
});

test('the bold cue is exclusive to the active state', () => {
    assert.equal(ruleFor('.plexiscribe-ribbon-tab:hover').includes('font-weight'), false,
        'hover must not reuse the selection cue');
    assert.equal(ruleFor('.plexiscribe-ribbon-tab').includes('font-weight: 700'), false,
        'idle tabs must not be bold');
});

test('JS still toggles the active class and mirrors aria-selected', () => {
    assert.match(js, /t\.classList\.toggle\("active", active\)/);
    assert.match(js, /t\.setAttribute\("aria-selected", active \? "true" : "false"\)/);
});
