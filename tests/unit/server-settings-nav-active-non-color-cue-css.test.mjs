/**
 * WCAG 1.4.1 (Use of Color) regression for the server-settings nav active link.
 *
 * `server-settings-ui.js` renders the section links as `.settings-tab` buttons
 * inside `.server-settings-nav` and toggles `.active` (plus `aria-selected`)
 * on the current section. In sidebar.css the active class changed just
 * `background` and `color`, while the base rule sets `border: none` and
 * carries no shadow, outline or pseudo-element: the current section was
 * painted by hue alone, so a greyscale or colour-blind sighted reader could
 * not tell which section was selected (aria-selected only aids assistive tech).
 *
 * The fix adds an inset left bar (box-shadow) on the active link only; the
 * original accent wash and ink are untouched. Scalar string/count assertions
 * only -- no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in sidebar.css`);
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

const ACTIVE = '.server-settings-nav .settings-tab.active';
const BASE = '.server-settings-nav .settings-tab';
// CSS keywords are ASCII case-insensitive; stylelint normalises currentColor
// to currentcolor in the committed stylesheet. The cue itself is unchanged.
const CUE = /box-shadow:\s*inset 3px 0 0 currentColor\s*;/i;

test('the committed base nav link had no non-colour cue (non-vacuity)', () => {
    const base = ruleFor(BASE);
    assert.equal(base.includes('border: none;'), true,
        'the base link has no border to carry a selection edge');
    assert.equal(base.includes('box-shadow'), false, 'no base shadow');
    assert.equal(base.includes('outline'), false, 'no base outline');
    assert.equal(base.includes('::before'), false, 'no base pseudo shape');
    assert.equal(base.includes('::after'), false, 'no base pseudo shape');
    assert.equal(base.includes('font-weight'), false, 'no base text-weight cue');
});

test('active nav link keeps its original colour tokens', () => {
    const active = ruleFor(ACTIVE);
    assert.equal(active.includes('background: var(--accent);'), true,
        'accent wash untouched');
    assert.equal(active.includes('color: var(--color-primary-contrast);'), true,
        'contrast ink untouched');
});

test('active nav link carries an inset left bar as a non-colour cue', () => {
    assert.equal(CUE.test(ruleFor(ACTIVE)), true,
        'a 3px inset bar marks the current section by shape, not hue');
});

test('the cue is scoped to the active link only', () => {
    assert.equal(ruleFor(BASE).includes('box-shadow'), false,
        'idle section links must carry no bar');
    assert.equal(ruleFor('.server-settings-nav .settings-tab:hover').includes('box-shadow'), false,
        'hover must not reuse the selection cue');
    assert.equal(ruleFor('.server-settings-nav .settings-tab.danger').includes('box-shadow'), false,
        'the danger link must not carry the cue');
    const occurrences = css.match(new RegExp(CUE.source, 'gi'))?.length ?? 0;
    assert.equal(occurrences, 2,
        'the bar appears only on the active link and its active:focus-visible ring restatement');
    const activeFocus = ruleFor('.server-settings-nav .settings-tab.active:focus-visible');
    assert.equal(CUE.test(activeFocus), true,
        'the inset focus ring restates the bar first so it is not clobbered');
});

test('markup keeps the selection semantic intact', () => {
    assert.equal(js.includes('class="settings-tab active" data-tab="overview"'), true);
    assert.equal(js.includes('aria-selected="true"'), true);
    assert.equal(js.includes('aria-selected="false"'), true);
});
