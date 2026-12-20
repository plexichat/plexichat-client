/**
 * Windows High Contrast / `forced-colors: active` PlexiStash file-card
 * selection regression.
 *
 * `.plexistash-file-card` is the file-manager card: createAccessibleFileCard()
 * (file-card.js) builds it as a `role="option"` with `aria-selected` and
 * mirrors that onto `.is-selected`, and bindFileManagerKeyboard()
 * (file-manager-keys.js) keeps both in sync while the container is a
 * `role="listbox"`. Selection is painted only with author colours - an accent
 * border plus an `--accent-soft` / `--bg-hover` wash. forced-colors collapses
 * every author border and background to the Canvas / CanvasText pair, so a
 * selected card becomes indistinguishable from its siblings apart from the
 * small native checkbox, and the listbox highlight disappears.
 *
 * plexistash.css now redraws both selection hooks with a system-colour
 * outline inside a forced-colors block, leaving the normal theme untouched.
 *
 * Tests inspect the stylesheet and module sources as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);
const fileCardJs = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/file-card.js', import.meta.url),
    'utf8',
);
const fileManagerKeysJs = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/file-manager-keys.js', import.meta.url),
    'utf8',
);

const selectedClass = '.plexistash-file-card.is-selected';
const selectedAria = ".plexistash-file-card[aria-selected='true']";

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

test('normal-theme selection relies on author colours only', () => {
    const base = ruleFor(css, '.plexistash-file-card');
    const byClass = ruleFor(css, selectedClass);
    const byAria = ruleFor(css, selectedAria);

    assert.equal(base.includes('border: 1px solid var(--border);'), true,
        'every card carries the same real 1px border');
    assert.equal(byClass.includes('border-color: var(--accent);'), true,
        'the selected card repaints the border with an author accent');
    assert.equal(byClass.includes('background: var(--accent-soft);'), true,
        'the selected card relies on an author background wash');
    assert.equal(/\boutline\s*:/.test(byClass), false,
        'the normal-theme selected card has no shape cue of its own');
    assert.equal(byAria.includes('border-color: var(--accent-color, #4f8cff);'), true,
        'the aria-selected mirror also only repaints the border colour');
    assert.equal(byAria.includes('background: var(--bg-hover, rgb(127 127 127 / 10%));'), true,
        'the aria-selected mirror also only repaints the background');
    assert.equal(/\boutline\s*:/.test(byAria), false,
        'the normal-theme aria-selected card has no shape cue of its own');
});

test('forced-colors redraws both selection hooks with a system-colour outline', () => {
    const block = forcedColorsBlockFor(css, selectedClass);

    assert.equal(block.includes(selectedClass), true,
        `${selectedClass} is covered by the forced-colors rule`);
    assert.equal(block.includes(selectedAria), true,
        'the aria-selected mirror must be redrawn too');
    assert.equal(/outline:\s*2px solid Highlight\s*;/.test(block), true,
        'a Highlight edge marks the selected card on a uniform Canvas');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the edge must stay inside the card so the grid/scrollport cannot clip it');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('the card keeps .is-selected and aria-selected in sync', () => {
    assert.equal(fileCardJs.includes("card.setAttribute('aria-selected', String(Boolean(selected)));"), true,
        'createAccessibleFileCard() exposes selection through aria-selected');
    assert.equal(fileCardJs.includes("if (selected) card.classList.add('is-selected');"), true,
        'the initial selection is mirrored onto .is-selected');
    assert.equal(fileCardJs.includes("card.classList.toggle('is-selected', checkbox.checked);"), true,
        'the card checkbox toggles the visual class');
    assert.equal(fileManagerKeysJs.includes("card.classList.toggle('is-selected', isSelected);"), true,
        'bindFileManagerKeyboard() refreshes the visual class');
    assert.equal(fileManagerKeysJs.includes("card.setAttribute('aria-selected', String(isSelected));"), true,
        'bindFileManagerKeyboard() refreshes the aria-selected mirror');
});
