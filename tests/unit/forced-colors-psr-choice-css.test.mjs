/**
 * Windows High Contrast / `forced-colors: active` pressed PlexiSum
 * conflict-choice regression.
 *
 * `.psr-choice.is-active` is the pressed state of the Yours / Server / Both
 * buttons in the PlexiSum conflict resolver (workspace-conflict.js toggles
 * `.is-active` and mirrors `aria-pressed`): an author accent fill, the
 * on-accent ink and an inset `box-shadow` bottom bar. The idle button
 * already carries the same `1px solid var(--border)` edge, so
 * forced-colors collapses the fill to Canvas, the ink to CanvasText and
 * strips the box-shadow bar - the pressed button becomes visually
 * identical to its idle siblings. The `.psr-row.is-local` / `.is-server`
 * value-cell outline covers only the local/server choices, not Both, so
 * the button itself still needs a forced-colors redraw. Audit after the
 * PlexiScript toolbar-button fix (0bff98c2): the PlexiScript toolbar
 * toggles, the PlexiScribe ribbon/find-option toggles, the PlexiSum
 * format buttons and the whiteboard tool buttons already redraw in
 * forced-colors, and the PlexiBoard/artifact-type chosen states pin a
 * check glyph that survives; the PlexiSum conflict-choice buttons did not.
 *
 * suite-workspace-fixes.css now redraws the pressed choice with Highlight /
 * HighlightText plus a real 1px CanvasText border (the same 1px edge every
 * choice already carries, so the geometry is unchanged). The normal theme
 * is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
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

const baseSelector = '.psr-choice';
const activeSelector = '.psr-choice.is-active';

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

test('.is-active is the live pressed marker on the PlexiSum conflict choices', () => {
    assert.equal(conflictJs.includes("button.classList.toggle('is-active', active);"), true,
        'workspace-conflict.js toggles .is-active from the chosen resolution');
    assert.equal(conflictJs.includes("button.setAttribute('aria-pressed', active ? 'true' : 'false');"), true,
        'workspace-conflict.js mirrors aria-pressed for the choice buttons');
    for (const [value, label] of [['local', 'Yours'], ['server', 'Server'], ['both', 'Both']]) {
        assert.equal(conflictJs.includes(`['${value}', '${label}']`), true,
            `${label} choice still present`);
    }
});

test('normal-theme choice carries its 1px edge and marks pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: 1px solid var(--border, #ccc);'), true,
        'the idle choice carries the 1px edge the forced-colors border must match');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle choice has no shape cue of its own');
    assert.equal(active.includes('background: var(--accent, #4a90e2);'), true,
        'the pressed fill is an author colour that collapses to Canvas');
    assert.equal(active.includes('color: var(--color-primary-contrast, #000);'), true,
        'the pressed ink is the author on-accent token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 var\(--accent, #4a90e2\)\s*;/.test(active), true,
        'the pressed bar is an inset box-shadow, which forced-colors strips');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the pressed choice declares no border of its own');
});

test('forced-colors redraws the pressed choice with system colours at the same 1px geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed conflict choice');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed choice a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'button ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 1px CanvasText border matches the edge every choice already carries');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent, #4a90e2);'), true,
        'the base rule still uses its original author fill');
    assert.equal(active.includes('Highlight'), false,
        'the base rule gained no system colours outside forced-colors');
});
