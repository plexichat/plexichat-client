/**
 * Windows High Contrast / `forced-colors: active` PlexiSum chart-wizard
 * step chips.
 *
 * `.plexisum-wizard-step-chip` (the "1. Data / 2. Type / ..." indicator
 * the chart wizard renders in panels-features.js, with `aria-current`
 * on the current step) marks the current step only with an accent
 * `border-color` and `--accent-ink` plus a 600 weight bump, and
 * completed steps only with a success `border-color` and ink.
 * forced-colors collapses every author border and ink colour to
 * CanvasText, so a completed step becomes indistinguishable from an
 * upcoming one and the current step reads apart from its siblings only
 * by weight. This is the wizard-step sibling of the sheet-tab and
 * format-button redraws in the same stylesheet.
 *
 * plexisum.css now redraws the current step with Highlight /
 * HighlightText plus a real 1px CanvasText border (the same 1px edge
 * every chip already carries, so the geometry is unchanged) and gives
 * completed steps the Highlight ink the sibling suite status pills use
 * for their good/done tone. The normal theme is untouched.
 *
 * Tests inspect the stylesheet (and the chip wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url),
    'utf8',
);
const panelsFeaturesJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-features.js', import.meta.url),
    'utf8',
);

const baseSelector = '.plexisum-wizard-step-chip';
const activeSelector = '.plexisum-wizard-step-chip.is-active';
const doneSelector = '.plexisum-wizard-step-chip.is-done';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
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

/** Body of the forced-colors media block whose prelude text covers `sel`. */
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

test('is-active / is-done are the live step markers on the wizard chips', () => {
    assert.equal(
        panelsFeaturesJs.includes("index === step ? ' is-active'"), true,
        'the wizard renders the current step chip with .is-active');
    assert.equal(
        panelsFeaturesJs.includes("index < step ? ' is-done'"), true,
        'the wizard renders completed step chips with .is-done');
    assert.equal(
        panelsFeaturesJs.includes("chip.setAttribute('aria-current', index === step ? 'step' : 'false');"), true,
        'the current step is also exposed to assistive technology');
});

test('normal theme marks step state with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);
    const done = ruleFor(css, doneSelector);

    assert.equal(base.includes('border: 1px solid var(--border);'), true,
        'every step chip carries a real 1px border in the normal theme');
    assert.equal(base.includes('border-radius: 999px;'), true,
        'the step indicator is a pill chip');
    assert.equal(active.includes('border-color: var(--accent);'), true,
        'the current step is marked only by an accent border-color repaint');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the current step ink collapses to CanvasText under forced-colors');
    assert.equal(done.includes('border-color: var(--success);'), true,
        'a completed step is marked only by a success border-color repaint');
    assert.equal(done.includes('color: var(--success);'), true,
        'the completed ink collapses to CanvasText under forced-colors');
    assert.equal(/font-weight\s*:/.test(done), false,
        'the completed step has no non-colour cue, so it vanishes against upcoming steps');
});

test('forced-colors redraws the current step and re-inks completed steps', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the current step chip');
    assert.equal(block.includes(doneSelector), true,
        'the forced block covers the completed step chip');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the current step a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'chip ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a real 1px CanvasText border matches the edge every chip already carries');
    assert.equal(/\.plexisum-wizard-step-chip\.is-done\s*\{\s*color:\s*Highlight\s*;\s*\}/.test(block), true,
        'completed steps get the Highlight ink the sibling status pills use for good/done');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const doneIndex = css.indexOf(`${doneSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', doneIndex);
    assert.equal(mediaIndex > doneIndex, true,
        'the forced-colors block must come after the base done rule');

    const done = ruleFor(css, doneSelector);
    assert.equal(done.includes('color: var(--success);'), true,
        'the base done rule still uses its original author ink token');
    assert.equal(done.includes('Highlight'), false,
        'the base done rule gained no system colour outside forced-colors');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the base active rule still uses its original author ink token');
    assert.equal(active.includes('Highlight'), false,
        'the base active rule gained no system colour outside forced-colors');
});
