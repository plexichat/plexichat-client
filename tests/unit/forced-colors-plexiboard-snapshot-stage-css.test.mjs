/**
 * Windows High Contrast / `forced-colors: active` PlexiBoard snapshot
 * stage list.
 *
 * `.plexiboard-snapshot-stage` (the capture/diff/upload/persist/confirm
 * markers renderSnapshotProgress() builds in operation-panel.js, with
 * `aria-current="step"` on the current stage and `.is-done` /
 * `.is-current` toggled as the pipeline advances) had no CSS rule
 * anywhere, so completed and current stages read exactly like upcoming
 * ones. The chips now carry the sibling wizard/timeline pill treatment:
 * the current stage is marked only with an accent border/ink plus a 600
 * weight bump, and completed stages only with a success border/ink.
 * forced-colors collapses every author border and ink colour to
 * CanvasText, so a completed stage becomes indistinguishable from an
 * upcoming one and the current stage reads apart from its siblings only
 * by weight. artifacts.css therefore redraws the current stage with
 * Highlight / HighlightText plus a real 1px CanvasText border (the same
 * 1px edge every chip already carries, so the geometry is unchanged)
 * and gives completed stages the Highlight ink the sibling suite status
 * pills use for their good/done tone.
 *
 * Tests inspect the stylesheet (and the stage wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
);
const operationPanelJs = readFileSync(
    new URL('../../src/js/suite/apps/plexiboard/operation-panel.js', import.meta.url),
    'utf8',
);

const listSelector = '.plexiboard-snapshot-stages';
const baseSelector = '.plexiboard-snapshot-stage';
const currentSelector = '.plexiboard-snapshot-stage.is-current';
const doneSelector = '.plexiboard-snapshot-stage.is-done';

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

test('is-done / is-current are the live stage markers on the snapshot list', () => {
    assert.equal(
        operationPanelJs.includes("marker.classList.toggle('is-done', index < model.stage);"), true,
        'completed snapshot stages are rendered with .is-done');
    assert.equal(
        operationPanelJs.includes("marker.classList.toggle('is-current', isCurrent);"), true,
        'the current snapshot stage is rendered with .is-current');
    assert.equal(
        operationPanelJs.includes("if (isCurrent) marker.setAttribute('aria-current', 'step');"), true,
        'the current stage is also exposed to assistive technology');
});

test('normal theme marks stage state with author colours on a real pill chip', () => {
    const list = ruleFor(css, listSelector);
    const base = ruleFor(css, baseSelector);
    const current = ruleFor(css, currentSelector);
    const done = ruleFor(css, doneSelector);

    assert.equal(list.includes('list-style: none;'), true,
        'the stage list is a chip row, not a numbered list');
    assert.equal(base.includes('border: 1px solid var(--border);'), true,
        'every stage chip carries a real 1px border in the normal theme');
    assert.equal(base.includes('border-radius: 999px;'), true,
        'the stage indicator is a pill chip');
    assert.equal(current.includes('border-color: var(--accent);'), true,
        'the current stage is marked only by an accent border-color repaint');
    assert.equal(current.includes('color: var(--accent-ink);'), true,
        'the current stage ink collapses to CanvasText under forced-colors');
    assert.equal(done.includes('border-color: var(--success);'), true,
        'a completed stage is marked only by a success border-color repaint');
    assert.equal(done.includes('color: var(--success);'), true,
        'the completed ink collapses to CanvasText under forced-colors');
    assert.equal(/font-weight\s*:/.test(done), false,
        'the completed stage has no non-colour cue, so it vanishes against upcoming stages');
});

test('forced-colors redraws the current stage and re-inks completed stages', () => {
    const block = forcedColorsBlockFor(css, currentSelector);
    const current = ruleFor(block, currentSelector);
    const done = ruleFor(block, doneSelector);

    assert.equal(block.includes(doneSelector), true,
        'the forced block covers the completed stage chip');
    assert.equal(/background:\s*Highlight\s*;/.test(current), true,
        'Highlight gives the current stage a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(current), true,
        'chip ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(current), true,
        'a real 1px CanvasText border matches the edge every chip already carries');
    assert.equal(/color:\s*Highlight\s*;/.test(done), true,
        'completed stages get the Highlight ink the sibling status pills use for good/done');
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

    const current = ruleFor(css, currentSelector);
    assert.equal(current.includes('color: var(--accent-ink);'), true,
        'the base current rule still uses its original author ink token');
    assert.equal(current.includes('Highlight'), false,
        'the base current rule gained no system colour outside forced-colors');
});
