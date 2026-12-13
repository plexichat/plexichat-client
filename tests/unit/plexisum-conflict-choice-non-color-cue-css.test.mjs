/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSum conflict-resolver
 * "Keep Yours / Server / Both" choice buttons (`.psr-choice`), rendered in
 * src/js/suite/apps/plexisum/workspace-conflict.js.
 *
 * Each row's chosen resolution is mirrored to `aria-pressed` (assistive tech)
 * and to the `.is-active` class (sighted users). The base rule declares a
 * `1px solid var(--border)` border, and the `.is-active` rule changed only
 * `background` and `color`: the border, radius, geometry and the fixed
 * "Yours"/"Server"/"Both" labels are byte-identical in either state, so a
 * greyscale / colour-blind sighted reader could not tell which value was
 * kept. (The neighbouring value cell does get an `outline`, but the selected
 * button itself had no shape or text cue.)
 *
 * The fix adds an inset bottom bar (box-shadow) to the active choice: a shape
 * cue that carries the state without hue. The accent fill and the
 * `aria-pressed` wiring are untouched; the ink was later switched from
 * var(--bg-primary, #fff) to the canonical on-accent token for AA (see the
 * contrast regression test). Scalar string/attribute assertions only --
 * no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url),
    'utf8',
);
const conflictJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace-conflict.js', import.meta.url),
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
    throw new Error(`${selector} not found in suite-workspace-fixes.css`);
}

test('base choice keeps its border but carries no shape cue of its own', () => {
    const base = ruleFor('.psr-choice');
    assert.equal(base.includes('border: 1px solid var(--border, #ccc);'), true,
        'the base border must stay untouched');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle choice has no shape cue to distinguish the selected one');
});

test('active choice keeps its accent fill and AA ink', () => {
    const active = ruleFor('.psr-choice.is-active');
    assert.equal(active.includes('background: var(--accent, #4a90e2);'), true,
        'the accent fill must stay untouched');
    // Was var(--bg-primary, #fff): near-white on --accent in the light theme
    // (1.75:1). The on-accent ink now clears AA -- see
    // psr-choice-selected-accent-ink-contrast-css.test.mjs.
    assert.equal(active.includes('color: var(--color-primary-contrast, #000);'), true,
        'the ink must be the canonical on-accent token, not --bg-primary/white');
    assert.equal(active.replace(/\/\*[\s\S]*?\*\//g, '').includes('var(--bg-primary'), false,
        'the theme-flipping surface token must not return as ink (comments excluded)');
});

test('active choice carries an inset bottom bar as a non-colour cue', () => {
    assert.match(
        ruleFor('.psr-choice.is-active'),
        /box-shadow:\s*inset 0 -2px 0 var\(--accent/,
        'the persistent selection must be marked by shape, not hue alone',
    );
});

test('cue is shape-only: no weight or glyph text, no psr-choice pseudo cue', () => {
    const active = ruleFor('.psr-choice.is-active');
    assert.equal(/font-weight\s*:/.test(active), false,
        'font weight must not be repurposed as the cue');
    assert.equal(/content\s*:/.test(active), false,
        'the cue must be a shape, not injected glyph text');
    assert.equal(/\.psr-choice\s*::(before|after)/.test(css), false,
        'no pseudo-element cue should duplicate or replace the bar');
});

test('JS still toggles .is-active and mirrors aria-pressed per choice', () => {
    assert.equal(conflictJs.includes("button.classList.toggle('is-active', active);"), true);
    assert.equal(conflictJs.includes("button.setAttribute('aria-pressed', active ? 'true' : 'false');"), true);
    assert.equal(conflictJs.includes('const active = button.dataset.choice === choice;'), true);
    for (const [value, label] of [['local', 'Yours'], ['server', 'Server'], ['both', 'Both']]) {
        assert.equal(conflictJs.includes(`['${value}', '${label}']`), true,
            `${label} choice label still present`);
    }
});
