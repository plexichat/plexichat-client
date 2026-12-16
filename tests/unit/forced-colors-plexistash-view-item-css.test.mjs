/**
 * Windows High Contrast / `forced-colors: active` pressed PlexiStash
 * view/collection item regression.
 *
 * `.plexistash-view-item.is-active` is the pressed state of the Stash
 * sidebar scope buttons built in stash-home.js (toggles `.is-active`,
 * mirrors `aria-pressed`); the collection buttons carry both
 * `.plexistash-view-item` and `.plexistash-collection`, so the same
 * `.is-active` rule marks them too. The pressed marking is only an
 * author `--surface-selected` fill, `--accent-ink` ink and
 * `font-weight: 600`, on a `border: 0` base whose per-scope icons and
 * labels never change with selection. Forced-colors collapses the
 * fill to Canvas and the ink to CanvasText, leaving weight as the
 * only cue - the collapse the sibling `.plexistash-tab.is-active`
 * and Grid/List view-toggle redraws in this file already removed.
 * Audit after the PlexiStash Grid/List view-toggle fix (adca7be4):
 * the launcher Grid/List toggle, stash view toggle, PlexiScript
 * toolbar, PlexiScribe ribbon/find-option, PlexiSum format and
 * whiteboard tool toggles already redraw in forced-colors, the
 * PlexiBoard/artifact-type/role/reaction/scope chosen states pin a
 * check glyph that survives, and the stash sort header swaps an
 * arrow glyph; the sidebar view/collection item did not.
 *
 * plexistash.css now redraws the pressed item with Highlight /
 * HighlightText plus an inset 2px outline (the full-width nav-row
 * edge other pressed controls use in forced-colors); an outline
 * adds no box, so sidebar row geometry is unchanged. The normal
 * theme is untouched.
 *
 * Tests inspect the stylesheet (and the item wiring) as text only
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

const baseSelector = '.plexistash-view-item';
const activeSelector = '.plexistash-view-item.is-active';
const collectionActiveSelector = '.plexistash-collection.is-active';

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

test('is-active is the live pressed marker on the Stash view/collection items', () => {
    assert.equal(stashHomeJs.includes("button.className = 'plexistash-view-item';"), true,
        'stash-home.js builds the scope buttons with .plexistash-view-item');
    assert.equal(stashHomeJs.includes("button.classList.add('is-active')"), true,
        'stash-home.js marks the active scope with .is-active');
    assert.equal(stashHomeJs.includes("button.className = 'plexistash-view-item plexistash-collection';"), true,
        'collection buttons carry .plexistash-view-item, so the same pressed rule marks them');
    assert.equal(stashHomeJs.includes("button.setAttribute('aria-pressed', String(scopeId === activeScope && !activeCollectionId));"), true,
        'stash-home.js mirrors aria-pressed for the view scope buttons');
    assert.equal(stashHomeJs.includes("allCollections.classList.toggle('is-active', !activeCollectionId);"), true,
        'stash-home.js toggles .is-active on the All collections button');
    assert.equal(stashHomeJs.includes("iconElement(viewIcons[scopeId] || 'folder')"), true,
        'the scope icon is fixed per scope, so it cannot signal selection');
});

test('normal-theme item carries border: 0 and marks pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: 0;'), true,
        'the idle item has no border edge of its own');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle item has no shape cue of its own');
    assert.equal(active.includes('background: var(--surface-selected);'), true,
        'the pressed fill is an author colour that collapses to Canvas');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the pressed ink is the author accent token');
    assert.equal(/font-weight:\s*600\s*;/.test(active), true,
        'weight is the only non-colour cue and is what forced-colors leaves behind');
    assert.equal(/(^|[{;])\s*(border|outline|box-shadow)\s*:/.test(active), false,
        'the pressed item declares no border, outline or shadow of its own');
});

test('forced-colors redraws the pressed item legibly on a Highlight fill', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed view item');
    assert.equal(block.includes(collectionActiveSelector), true,
        'the forced block also covers the pressed collection item');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed item a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'label ink must stay legible on the Highlight fill');
    assert.equal(/outline:\s*2px\s+solid\s+HighlightText\s*;/.test(block), true,
        'an inset 2px outline matches the full-width nav-row edge used in forced-colors');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the outline is inset so it adds no box and sidebar geometry is unchanged');
    assert.equal(block.includes('.plexistash-view-count'), true,
        'the count badge inside the pressed item is redrawn too');
    assert.equal(/\bcolor:\s*HighlightText\s*;/.test(block.split('.plexistash-view-count')[1] ?? ''), true,
        'count ink stays HighlightText on the Highlight fill');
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
