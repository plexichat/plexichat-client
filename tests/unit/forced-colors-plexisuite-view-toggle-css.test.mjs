/**
 * Windows High Contrast / `forced-colors: active` active-view-filter regression.
 *
 * `.plexisuite-view-toggle-btn.is-active` is the selected view-mode filter in
 * the PlexiSuite launcher and the PlexiStash toolbar (toggled with `aria-pressed`
 * in suite/launcher/preferences.js and suite/apps/plexistash/stash-home.js).
 * Its only distinguishing styles are an author fill (`--accent`), a hard-coded
 * ink and an inset box-shadow bar. forced-colors collapses author colours to
 * the Canvas / CanvasText pair and forces box-shadow to none, so the selected
 * filter becomes visually identical to its sibling and the choice disappears.
 * launcher.css now redraws it with the Highlight / HighlightText system colours
 * plus a CanvasText edge inside a forced-colors block, leaving the normal theme
 * alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);

const selector = '.plexisuite-view-toggle-btn.is-active';

/** Declaration body for an exact selector prelude (brace-balanced). */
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

/** Body of the forced-colors media block that covers `sel`. */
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

test('normal-theme active view filter relies on author fill plus a stripped shadow', () => {
    const base = ruleFor(css, '.plexisuite-view-toggle-btn');
    const active = ruleFor(css, selector);

    assert.equal(/border:\s*0\s*;/.test(base), true,
        'the base toggle has no border to survive forced-colors');
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(active), true,
        'the selected filter relies on an author background token');
    assert.equal(/color:\s*#0b0f19\s*;/.test(active), true,
        'the selected filter relies on a hard-coded author ink');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i.test(active), true,
        'the shape cue is a box-shadow, which forced-colors forces to none');
    assert.equal(/(^|[^-;{])border(?:-(?:top|right|bottom|left))?\s*:/.test(active), false,
        'the selected filter has no real border to survive forced-colors');
});

test('forced-colors redraws the active view filter with system colours and an edge', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the selected filter a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px solid CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the selected filter distinct on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const baseIndex = css.indexOf(`${selector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active-filter rule');

    const active = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(active), true,
        'the base active filter still uses its original theme token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i.test(active), true,
        'the base inset-bar cue is preserved for normal themes');
});
