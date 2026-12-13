/**
 * Windows High Contrast / `forced-colors: active` data-export timeline
 * step chips.
 *
 * `.data-export-timeline-step` (the "Pending / Approved / Generating /
 * Ready / Downloaded" lifecycle indicator renderDataExportTimeline()
 * builds in data-export.js, with `aria-current="step"` on the current
 * step) marks the current step only with an accent fill plus a 600
 * weight bump, and completed steps only with a success tint and ink,
 * both repainting the 1px edge `transparent`. The chip text is the
 * step name in every state, so state is carried by colour alone.
 * forced-colors collapses every author fill and ink colour to the
 * system Canvas / CanvasText pair (and transparent stays transparent),
 * so a completed step becomes indistinguishable from an upcoming one,
 * the current step reads apart from its siblings only by weight, and
 * done/current lose the edge upcoming steps keep. This is the
 * data-export sibling of the chart-wizard step-chip redraw in
 * plexisum.css.
 *
 * settings.css now redraws the current step with Highlight /
 * HighlightText plus a real 1px CanvasText border (the same 1px edge
 * every chip already carries, so the geometry is unchanged), restores
 * that edge on completed steps, and gives completed steps the
 * Highlight ink the sibling suite status pills use for their good/done
 * tone. The normal theme is untouched.
 *
 * Tests inspect the stylesheet (and the chip wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const dataExportJs = readFileSync(
    new URL('../../src/js/settings/account/data-export.js', import.meta.url),
    'utf8',
);

const baseSelector = '.data-export-timeline-step';
const currentSelector = '.data-export-timeline-step[data-state="current"]';
const doneSelector = '.data-export-timeline-step[data-state="done"]';
const upcomingSelector = '.data-export-timeline-step[data-state="upcoming"]';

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

test('done / current / upcoming are the live step markers on the timeline chips', () => {
    assert.equal(
        dataExportJs.includes("state = 'done';"), true,
        'the timeline renders completed steps with data-state="done"');
    assert.equal(
        dataExportJs.includes("state = 'current';"), true,
        'the timeline renders the active step with data-state="current"');
    assert.equal(
        dataExportJs.includes('li.dataset.state = state;'), true,
        'step state is carried only by the data-state attribute');
    assert.equal(
        dataExportJs.includes("li.setAttribute('aria-current', 'step');"), true,
        'the current step is also exposed to assistive technology');
    assert.equal(
        dataExportJs.includes('li.textContent = DATA_EXPORT_STATUS_LABELS[step] || step;'), true,
        'the chip text is the step name in every state, so done/current/upcoming reads by colour alone');
});

test('normal theme marks step state with author colours and a transparent edge only', () => {
    const base = ruleFor(css, baseSelector);
    const current = ruleFor(css, currentSelector);
    const done = ruleFor(css, doneSelector);

    assert.equal(base.includes('border: 1px solid var(--border);'), true,
        'every step chip carries a real 1px border in the normal theme');
    assert.equal(base.includes('border-radius: 999px;'), true,
        'the timeline indicator is a pill chip');
    assert.equal(current.includes('background: var(--accent, #6366f1);'), true,
        'the current step is marked only by an accent fill repaint');
    assert.equal(current.includes('border-color: transparent;'), true,
        'the current step drops the edge upcoming steps keep');
    assert.equal(done.includes('border-color: transparent;'), true,
        'a completed step drops the edge upcoming steps keep');
    assert.equal(done.includes('color: #8ee0a1;'), true,
        'the completed ink collapses to CanvasText under forced-colors');
    assert.equal(/font-weight\s*:/.test(done), false,
        'the completed step has no non-colour cue, so it vanishes against upcoming steps');
});

test('forced-colors redraws the current step and re-inks completed steps', () => {
    const block = forcedColorsBlockFor(css, currentSelector);
    const current = ruleFor(block, currentSelector);
    const done = ruleFor(block, doneSelector);

    assert.equal(block.includes(doneSelector), true,
        'the forced block covers the completed step chip');
    assert.equal(/background:\s*Highlight\s*;/.test(current), true,
        'Highlight gives the current step a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(current), true,
        'chip ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(current), true,
        'a real 1px CanvasText border matches the edge every chip already carries');
    assert.equal(/color:\s*Highlight\s*;/.test(done), true,
        'completed steps get the Highlight ink the sibling status pills use for good/done');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(done), true,
        'completed steps regain the edge their transparent border-color drops');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(block.includes(upcomingSelector), false,
        'upcoming steps keep the base CanvasText styling and need no remap');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const doneIndex = css.indexOf(`${doneSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', doneIndex);
    assert.equal(mediaIndex > doneIndex, true,
        'the forced-colors block must come after the base done rule');

    const done = ruleFor(css, doneSelector);
    assert.equal(done.includes('color: #8ee0a1;'), true,
        'the base done rule still uses its original author ink');
    assert.equal(done.includes('Highlight'), false,
        'the base done rule gained no system colour outside forced-colors');
    assert.equal(done.includes('border-color: transparent;'), true,
        'the base done rule still drops its edge in the normal theme');

    const current = ruleFor(css, currentSelector);
    assert.equal(current.includes('background: var(--accent, #6366f1);'), true,
        'the base current rule still uses its original author fill');
    assert.equal(current.includes('Highlight'), false,
        'the base current rule gained no system colour outside forced-colors');
});
