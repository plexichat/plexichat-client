/**
 * WCAG 1.4.1 (Use of Color) regression for the mobile bottom-nav active item.
 *
 * `setActiveNav()` in src/js/mobile.js toggles `.active` on the current
 * `.mobile-nav-item` and mirrors it to `aria-current="page"` (assistive tech
 * only). In responsive.css the active class changed just `background` and
 * `color`, while the base rule sets `border: none` and carries no shadow,
 * outline or pseudo-element: the current destination was painted by hue
 * alone, so a greyscale or colour-blind sighted reader could not tell which
 * nav item was selected.
 *
 * The fix adds an inset bottom bar (box-shadow) on the active item only; the
 * original accent wash and ink are untouched. Scalar string/count assertions
 * only — no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/mobile.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in responsive.css`);
    const open = match.index + match[0].length - 1;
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

const ACTIVE = 'body.mobile-layout .mobile-nav-item.active';
const BASE = 'body.mobile-layout .mobile-nav-item';
const CUE = /box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i;

test('the committed base nav item had no non-colour cue (non-vacuity)', () => {
    const base = ruleFor(BASE);
    assert.equal(base.includes('border: none;'), true,
        'the base item has no border to carry a selection edge');
    assert.equal(base.includes('box-shadow'), false, 'no base shadow');
    assert.equal(base.includes('outline'), false, 'no base outline');
    assert.equal(base.includes('::before'), false, 'no base pseudo shape');
    assert.equal(base.includes('::after'), false, 'no base pseudo shape');
    assert.equal(base.includes('font-weight'), false, 'no base text-weight cue');
});

test('active nav item keeps its original colour tokens', () => {
    const active = ruleFor(ACTIVE);
    assert.equal(active.includes('background: rgb(var(--accent-rgb), 0.14);'), true,
        'accent wash untouched');
    assert.equal(active.includes('color: var(--accent);'), true,
        'accent ink untouched');
});

test('active nav item carries an inset bottom bar as a non-colour cue', () => {
    const active = ruleFor(ACTIVE);
    assert.equal(CUE.test(active), true,
        'a 2px inset bar marks the current destination by shape, not hue');
});

test('the cue is scoped to the active item only', () => {
    assert.equal(ruleFor(BASE).includes('box-shadow'), false,
        'idle nav items must carry no bar');
    const occurrences = (css.match(new RegExp(CUE.source, 'gi')) || []).length;
    assert.equal(occurrences, 1, 'exactly one rule carries the bar (the active item)');
});

test('JS keeps the selection semantic intact', () => {
    assert.equal(js.includes("classList.toggle('active', active)"), true);
    assert.equal(js.includes("setAttribute('aria-current', 'page')"), true);
    assert.equal(js.includes("removeAttribute('aria-current')"), true);
});
