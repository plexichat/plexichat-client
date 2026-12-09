/**
 * WCAG 1.4.10 reflow guard for the server-sticker settings grid.
 *
 * `#server-sticker-list` (servers.css) is the same `<div class="emoji-list">`
 * in the same fullscreen server-settings modal as `#server-emoji-list`, but
 * the container-capped grid added for the emoji list is scoped to that id
 * only. The sticker list therefore fell back to the generic `.emoji-list`
 * thumb grid (emoji-picker.css): `repeat(auto-fill, minmax(80px, 1fr))` with
 * a 12px gap. At the 320px CSS width produced by 400% zoom the pane content
 * box is 320 - 2x24px modal padding - 2x16px main padding = 240px, so the
 * 80px floor put two ~114px columns across the pane for rows that must hold
 * a preview, the sticker name and the >=24px Delete button -- the name was
 * squeezed to a sliver even after the ellipsis rules below stopped it
 * painting over the button. Give the sticker list the same
 * `minmax(min(100%, 280px), 1fr)` floor and `--space-md` gap as its emoji
 * sibling so one column always fits; wider panes keep the 280px rhythm on
 * both tabs. Geometry only; colours and type are untouched.
 *
 * Reads source as text — scalar assertions only, no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/servers.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of an exact selector (brace-balanced). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('the server-sticker grid track floor is capped at the container width', () => {
    const block = blockFor('#server-sticker-list');
    assert.match(
        block,
        /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(min\(100%,\s*280px\),\s*1fr\)\);/,
        'track floor must be min(100%, 280px) so it can never exceed its pane',
    );
    assert.doesNotMatch(
        block,
        /minmax\(80px/,
        'the sticker list must not keep the generic 80px thumb-grid floor',
    );
});

test('at a 320px viewport the capped floor fits one column where 80px gave two squeezed columns', () => {
    // Scalar geometry: fullscreen modal padding --space-lg (24px) per side
    // plus .server-settings-main padding --space-md (16px) per side.
    const viewport = 320;
    const paneContent = viewport - 2 * 24 - 2 * 16;
    const oldFloor = 80;
    const oldGap = 12; // .emoji-list gap in emoji-picker.css
    const oldColumns = Math.floor((paneContent + oldGap) / (oldFloor + oldGap));
    const oldTrack = (paneContent - (oldColumns - 1) * oldGap) / oldColumns;
    const newFloor = Math.min(paneContent, 280);
    assert.equal(paneContent, 240);
    assert.equal(oldColumns, 2, 'the generic 80px floor placed two columns in a 240px pane');
    assert.equal(oldTrack, 114, 'each sticker row was squeezed into a 114px column');
    assert.equal(newFloor <= paneContent, true, 'capped floor fits one full-width column');
});

test('the fix is geometry-only and keeps the sticker row shrink guards', () => {
    const block = blockFor('#server-sticker-list');
    assert.match(block, /display:\s*grid;/);
    assert.match(block, /gap:\s*var\(--space-md\);/);
    assert.doesNotMatch(block, /\bcolor\s*:/, 'no colour declaration added');
    assert.doesNotMatch(block, /\bfont-size\s*:/, 'no type declaration added');
    // The row/name ellipsis guards from the earlier sticker reflow fix stay.
    assert.match(blockFor('#server-sticker-list .emoji-item'), /min-width:\s*0;/);
    const name = blockFor('#server-sticker-list .emoji-name');
    assert.match(name, /white-space:\s*nowrap;/);
    assert.match(name, /text-overflow:\s*ellipsis;/);
    // And the emoji sibling keeps its own capped floor (no cross-talk).
    assert.match(
        blockFor('#server-emoji-list'),
        /minmax\(min\(100%,\s*280px\),\s*1fr\)/,
    );
});
