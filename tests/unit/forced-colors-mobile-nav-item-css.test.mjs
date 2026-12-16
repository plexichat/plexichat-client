/**
 * Windows High Contrast / `forced-colors: active` active mobile bottom-nav
 * item regression.
 *
 * `body.mobile-layout .mobile-nav-item.active` is the pressed/current state
 * of the mobile bottom-nav items in app.html; setActiveNav() in mobile.js
 * toggles `.active` and mirrors `aria-current="page"`. The normal-theme
 * marking is an author accent wash and ink plus an inset box-shadow bottom
 * bar, on a `border: none` base whose per-item icons and labels never change
 * with selection. Forced-colors collapses the wash to Canvas and the ink to
 * CanvasText and strips box-shadows outright, so the shape cue vanishes and
 * the current destination is unmarked - the collapse the sibling pressed-item
 * redraws (e.g. `.plexistash-view-item.is-active`) already removed.
 *
 * Audit after the PlexiStash view-item fix: the launcher and Stash Grid/List
 * view toggles, Stash view/collection items, PlexiScript toolbar and
 * PlexiScribe ribbon toggles already redraw in forced-colors; the
 * PlexiBoard template/tool, artifact-type, role, reaction, search-scope and
 * cell-picker chosen states pin a check glyph that survives; the Stash file
 * cards carry a real checked checkbox and the sort header swaps an arrow
 * glyph; the mobile nav item did not.
 *
 * responsive.css now redraws the active item with Highlight /
 * HighlightText plus an inset 2px outline; an outline adds no box, so nav
 * geometry and the normal theme are unchanged.
 *
 * Tests inspect the stylesheet (and the item wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const mobileJs = readFileSync(
    new URL('../../src/js/mobile.js', import.meta.url),
    'utf8',
);
const appHtml = readFileSync(
    new URL('../../src/app.html', import.meta.url),
    'utf8',
);

const baseSelector = 'body.mobile-layout .mobile-nav-item';
const activeSelector = 'body.mobile-layout .mobile-nav-item.active';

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

test('active is the live current marker on the mobile nav items', () => {
    assert.equal(mobileJs.includes('item.classList.toggle(\'active\', active)'), true,
        'mobile.js marks the current nav item with .active');
    assert.equal(mobileJs.includes("item.setAttribute('aria-current', 'page')"), true,
        'mobile.js mirrors aria-current on the active item');
    assert.equal(appHtml.includes('class="mobile-nav-item active"'), true,
        'app.html renders the items with .mobile-nav-item');
    assert.equal(appHtml.includes('ph ph-house'), true,
        'each item icon is fixed per destination, so it cannot signal current');
});

test('normal-theme item carries border: none and marks active with author colours plus a shadow bar', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: none;'), true,
        'the idle item has no border edge of its own');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle item has no shape cue of its own');
    assert.equal(active.includes('background: rgb(var(--accent-rgb), 0.14);'), true,
        'the active wash is an author colour that collapses to Canvas');
    assert.equal(active.includes('color: var(--accent);'), true,
        'the active ink is the author accent token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentcolor\s*;/.test(active), true,
        'the only shape cue is a box-shadow, which forced-colors strips');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(active), false,
        'the active item declares no border or outline of its own');
});

test('forced-colors redraws the active item legibly on a Highlight fill', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the active mobile nav item');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active item a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'label ink must stay legible on the Highlight fill');
    assert.equal(/outline:\s*2px\s+solid\s+HighlightText\s*;/.test(block), true,
        'an inset 2px outline replaces the stripped shadow bar');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the outline is inset so it adds no box and nav geometry is unchanged');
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
    assert.equal(active.includes('background: rgb(var(--accent-rgb), 0.14);'), true,
        'the base rule still uses its original author wash');
    assert.equal(active.includes('Highlight'), false,
        'the base rule gained no system colours outside forced-colors');
});
