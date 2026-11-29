/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSuite rail's active item.
 *
 * `src/suite.html` renders every app as a `.suite-rail-item` button with a
 * fixed Phosphor icon and text label, and `syncRailActiveState()` in
 * `src/js/suite/shell.js` only toggles `.active` (plus `aria-current`). In
 * suite-shell.css that class changed just `background` and `color`, while the
 * base rule sets `border: none`, so the current app was distinguishable from
 * its siblings by colour alone. A greyscale or colour-blind sighted reader
 * could not tell which app was open (aria-current only aids assistive tech).
 *
 * The fix adds an inset 3px left bar via box-shadow: a persistent shape cue
 * carried by no sibling and independent of hue. The non-colour cue leaves the
 * colour tokens (`--surface-selected` fill and the `--accent-ink` text token)
 * alone. The stylesheet is read as text only (scalar/boolean assertions,
 * no DOM or deep object diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in suite-shell.css`);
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

const ACTIVE = '.suite-rail-item.active';

test('active rail item keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(ACTIVE);
    assert.equal(active.includes('background: var(--surface-selected);'), true,
        'the selected fill must stay untouched');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the accent-text ink token must stay untouched');
});

test('active rail item exposes an inset left bar as a non-colour cue', () => {
    const active = ruleFor(ACTIVE);
    assert.equal(active.includes('box-shadow: inset 3px 0 0 var(--accent-ink);'), true,
        'a 3px inset bar marks the current app by shape, not hue');
});

test('the bar is scoped to the active item only', () => {
    assert.equal(ruleFor('.suite-rail-item').includes('box-shadow'), false,
        'idle rail items must carry no bar');
    assert.equal(ruleFor('.suite-rail-item:hover').includes('box-shadow'), false,
        'hover must not reuse the selection cue');
});

test('the shape cue lives in the normal theme, not in the forced-colors block', () => {
    const cueAt = css.indexOf('box-shadow: inset 3px 0 0 var(--accent-ink);');
    const fcAt = css.indexOf('@media (forced-colors: active)');
    assert.equal(cueAt !== -1 && cueAt < fcAt, true,
        'the bar must be a normal-theme declaration; forced-colors draws its own edge');
    assert.equal(ruleFor('.suite-rail-item').includes('border: none;'), true,
        'base rule is unchanged, so the forced-colors contract still holds');
});
