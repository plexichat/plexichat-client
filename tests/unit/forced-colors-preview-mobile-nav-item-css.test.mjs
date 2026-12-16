/**
 * Windows High Contrast / `forced-colors: active` active preview mobile
 * nav pill regression.
 *
 * `.mobile-preview .preview-mobile-nav-item.active` is the first of four
 * empty pills in the mobile layout-mode preview mock in settings.html; it
 * illustrates the current destination of the real mobile bottom nav. The
 * normal-theme marking is only its author `--accent` background against the
 * idle pills' translucent white background, and no pill declares a border,
 * outline, icon or label. Forced-colors collapses both backgrounds to
 * Canvas, so the active pill becomes indistinguishable from its idle
 * siblings - the same collapse the real
 * `body.mobile-layout .mobile-nav-item.active` redraw in responsive.css
 * (f5675743) and the sibling Stash view/collection item and Grid/List
 * view-toggle redraws already removed. Audit at that fix: those items
 * redraw in forced-colors, the Stash file cards carry a real checked
 * checkbox and the sort header swaps an arrow glyph, and the settings
 * layout-card radio selection pins a check glyph; the preview pill did not.
 *
 * settings.css now redraws the active pill with a Highlight fill inside
 * forced-colors; a background adds no box, so preview geometry and the
 * normal theme are unchanged.
 *
 * Tests inspect the stylesheet (and the preview wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const settingsHtml = readFileSync(
    new URL('../../src/settings.html', import.meta.url),
    'utf8',
);

const baseSelector = '.mobile-preview .preview-mobile-nav-item';
const activeSelector = '.mobile-preview .preview-mobile-nav-item.active';

/** Declaration body for the first exact selector prelude (brace-balanced). */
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

test('active pill is the current marker in the layout-mode preview mock', () => {
    assert.equal(settingsHtml.includes('class="preview-mobile-nav-item active"'), true,
        'settings.html renders the first preview pill active');
    assert.equal(settingsHtml.includes('value="mobile"'), true,
        'the preview mock belongs to the mobile layout-mode radio card');
    assert.equal(settingsHtml.includes('preview-mobile-nav-item'), true,
        'each pill is an empty div, so background is its only marking');
});

test('normal-theme pills carry no border or outline cue', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('background: rgb(255, 255, 255, 0.12);'), true,
        'the idle pill marking is a translucent author background that collapses to Canvas');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(base), false,
        'the idle pill has no shape cue of its own');
    assert.equal(active.includes('background: var(--accent);'), true,
        'the active marking is an author accent background that collapses to Canvas');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(active), false,
        'the active pill declares no border or outline of its own');
    assert.equal(active.includes('Highlight'), false,
        'the base active rule gained no system colours outside forced-colors');
});

test('forced-colors redraws the active preview pill on a Highlight fill', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the active preview mobile nav pill');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight distinguishes the active pill from the Canvas idle pills');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(/box-shadow\s*:/.test(block), false,
        'the redraw must not depend on box-shadow, which forced-colors strips');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent);'), true,
        'the base rule still uses its original author accent background');
});
