/**
 * Windows High Contrast / `forced-colors: active` PlexiBoard operation
 * history step markers.
 *
 * `.plexiboard-history-jump` (the per-entry jump buttons
 * renderHistoryPanel() builds in operation-panel.js) marks the history
 * cursor with `.is-current` on the row plus `aria-current="step"` on
 * the button, and rows past the cursor with `.is-undone`. Neither state
 * had a CSS rule anywhere, so the current step read exactly like every
 * other entry and an undone step like an applied one. The chips now
 * carry the sibling wizard/timeline/stage treatment: the current step
 * is marked only with an accent border/ink plus a 600 weight bump, and
 * undone steps only with the muted ink. forced-colors collapses every
 * author border and ink colour to CanvasText, so the current step would
 * read apart from its siblings only by weight and an undone step would
 * become indistinguishable from an applied one. artifacts.css therefore
 * redraws the current step with Highlight / HighlightText plus a real
 * 1px CanvasText edge (the snapshot stage-chip treatment in the same
 * file) and gives undone steps the GrayText ink the sibling suite
 * status pills use for their muted tone.
 *
 * Tests inspect the stylesheet (and the history wiring) as text only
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

const currentSelector = '.plexiboard-history-entry.is-current .plexiboard-history-jump';
const undoneSelector = '.plexiboard-history-entry.is-undone .plexiboard-history-jump';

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

test('is-current / is-undone are the live step markers on the history entries', () => {
    assert.equal(
        operationPanelJs.includes("row.classList.add('is-current');"), true,
        'the cursor entry is rendered with .is-current');
    assert.equal(
        operationPanelJs.includes("row.classList.add('is-undone');"), true,
        'entries past the cursor are rendered with .is-undone');
    assert.equal(
        operationPanelJs.includes("button.setAttribute('aria-current', 'step');"), true,
        'the current step is also exposed to assistive technology');
    assert.equal(
        operationPanelJs.includes("row.classList.toggle('is-current', isCurrent);"), true,
        'updateHistoryPanel repaints the current marker in place');
    assert.equal(
        operationPanelJs.includes("row.classList.toggle('is-undone', index > log.cursor);"), true,
        'updateHistoryPanel repaints the undone marker in place');
});

test('normal theme marks the current step with author colours and undone steps muted', () => {
    const current = ruleFor(css, currentSelector);
    const undone = ruleFor(css, undoneSelector);

    assert.equal(current.includes('border-color: var(--accent);'), true,
        'the current step is marked only by an accent border-color repaint');
    assert.equal(current.includes('color: var(--accent-ink);'), true,
        'the current step ink collapses to CanvasText under forced-colors');
    assert.equal(/font-weight\s*:\s*600\s*;/.test(current), true,
        'the weight bump is the only cue that would survive forced-colors');
    assert.equal(undone.includes('color: var(--text-muted);'), true,
        'an undone step is marked only by its muted author ink');
    assert.equal(/font-weight\s*:/.test(undone), false,
        'the undone step has no non-colour cue, so it vanishes against applied steps');
});

test('forced-colors redraws the current step and re-inks undone steps', () => {
    const block = forcedColorsBlockFor(css, currentSelector);
    const current = ruleFor(block, currentSelector);
    const undone = ruleFor(block, undoneSelector);

    assert.equal(block.includes(undoneSelector), true,
        'the forced block covers the undone history step');
    assert.equal(/background:\s*Highlight\s*;/.test(current), true,
        'Highlight gives the current step a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(current), true,
        'step ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(current), true,
        'a real 1px CanvasText border redraws the edge forced-colors strips');
    assert.equal(/color:\s*GrayText\s*;/.test(undone), true,
        'undone steps get the GrayText ink the sibling status pills use for muted');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const undoneIndex = css.indexOf(`${undoneSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', undoneIndex);
    assert.equal(mediaIndex > undoneIndex, true,
        'the forced-colors block must come after the base undone rule');

    const undone = ruleFor(css, undoneSelector);
    assert.equal(undone.includes('color: var(--text-muted);'), true,
        'the base undone rule still uses its original author ink token');
    assert.equal(undone.includes('Highlight'), false,
        'the base undone rule gained no system colour outside forced-colors');

    const current = ruleFor(css, currentSelector);
    assert.equal(current.includes('color: var(--accent-ink);'), true,
        'the base current rule still uses its original author ink token');
    assert.equal(current.includes('Highlight'), false,
        'the base current rule gained no system colour outside forced-colors');
});
