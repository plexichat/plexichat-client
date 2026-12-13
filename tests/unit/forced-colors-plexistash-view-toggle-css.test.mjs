/**
 * Windows High Contrast / `forced-colors: active` pressed PlexiStash
 * view-toggle regression.
 *
 * `.plexistash-view-toggle-btn.is-active` is the pressed state of the
 * Grid / List buttons built by renderStashViewToggle in stash-home.js
 * (toggles `.is-active`, mirrors `aria-pressed`): an author
 * `--surface-selected` fill, `--accent-ink` ink and an inset `box-shadow`
 * bottom bar. The base button sets `border: 0` and each mode keeps its
 * own icon whether selected or not, so forced-colors collapses the fill
 * to Canvas, the ink to CanvasText and strips the box-shadow bar - the
 * pressed mode becomes visually identical to its idle sibling. Audit
 * after the PlexiSum conflict-choice fix (5e3f0737): the PlexiScript
 * toolbar, PlexiScribe ribbon/find-option, PlexiSum format and
 * whiteboard tool toggles already redraw in forced-colors, and the
 * PlexiBoard/artifact-type/role/reaction/scope chosen states pin a check
 * glyph that survives; the PlexiStash view-toggle did not.
 *
 * plexistash.css now redraws the pressed toggle with Highlight /
 * HighlightText plus a real 2px CanvasText border (the edge other
 * border-none pressed controls use in forced-colors); the fixed 26x24px
 * box is border-box, so the outer geometry is unchanged. The normal
 * theme is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);
const stashHomeJs = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

const baseSelector = '.plexistash-view-toggle-btn';
const activeSelector = '.plexistash-view-toggle-btn.is-active';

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

test('is-active is the live pressed marker on the PlexiStash view toggle', () => {
    assert.equal(stashHomeJs.includes("button.classList.toggle('is-active', viewMode === mode);"), true,
        'stash-home.js toggles .is-active from the current view mode');
    assert.equal(stashHomeJs.includes("button.setAttribute('aria-pressed', String(viewMode === mode));"), true,
        'stash-home.js mirrors aria-pressed for the view-toggle buttons');
    assert.equal(stashHomeJs.includes("mode === 'grid' ? 'squares-four' : 'list-bullets'"), true,
        'the icon is fixed per mode, so it cannot signal selection');
});

test('normal-theme toggle carries border: 0 and marks pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: 0;'), true,
        'the idle toggle has no border edge of its own');
    assert.equal(/width:\s*26px\s*;/.test(base), true,
        'the toggle keeps its fixed 26px width');
    assert.equal(/height:\s*24px\s*;/.test(base), true,
        'the toggle keeps its fixed 24px height');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle toggle has no shape cue of its own');
    assert.equal(active.includes('background: var(--surface-selected);'), true,
        'the pressed fill is an author colour that collapses to Canvas');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the pressed ink is the author accent token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentcolor\s*;/.test(active), true,
        'the pressed bar is an inset box-shadow, which forced-colors strips');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the pressed toggle declares no border of its own');
});

test('forced-colors redraws the pressed toggle with system colours at the same box geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed view toggle');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed toggle a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'icon ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 2px CanvasText border matches the edge other border-none pressed controls use');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--surface-selected);'), true,
        'the base rule still uses its original author fill');
    assert.equal(active.includes('Highlight'), false,
        'the base rule gained no system colours outside forced-colors');
});
