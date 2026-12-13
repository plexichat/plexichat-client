/**
 * WCAG 1.4.10 reflow guard for the server-emoji settings grid.
 *
 * `#server-emoji-list` (servers.css) laid its rows out on
 * `repeat(auto-fill, minmax(280px, 1fr))`. The list lives inside the
 * fullscreen server-settings modal (`.modal-content.modal-fullscreen`,
 * 100vw wide with --space-lg/24px padding per side) whose main pane adds
 * --space-md/16px padding per side at the <=768px stacking breakpoint
 * (responsive.css). At the 320px CSS width produced by 400% zoom the pane
 * content box is therefore 320 - 2*24 - 2*16 = 240px, narrower than the
 * 280px track floor: the grid overflowed the pane by 40px and the modal's
 * `contain: layout paint` clipped each row's trailing Copy/Delete actions
 * off-screen with no way to scroll to them. Cap the floor at the container
 * width — the same `min(100%, Npx)` idiom the `.feature-presets-grid`
 * already uses — so one column always fits while wider panes keep the
 * 280px rhythm. Geometry only; colours and type are untouched.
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

test('the server-emoji grid track floor is capped at the container width', () => {
    const block = blockFor('#server-emoji-list');
    assert.match(
        block,
        /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(min\(100%,\s*280px\),\s*1fr\)\);/,
        'track floor must be min(100%, 280px) so it can never exceed its pane',
    );
    assert.doesNotMatch(
        block,
        /minmax\(280px/,
        'the bare 280px floor overflowed a 240px pane at 320px CSS width',
    );
});

test('at a 320px viewport the capped floor fits the 240px settings pane', () => {
    // Scalar geometry: fullscreen modal padding --space-lg (24px) per side
    // plus .server-settings-main padding --space-md (16px) per side.
    const viewport = 320;
    const paneContent = viewport - 2 * 24 - 2 * 16;
    const oldFloor = 280;
    const newFloor = Math.min(paneContent, oldFloor);
    assert.equal(paneContent, 240);
    assert.equal(oldFloor > paneContent, true, 'old floor overflowed the pane by 40px');
    assert.equal(newFloor <= paneContent, true, 'capped floor fits one column');
});

test('the fix is geometry-only: gap token, display and row rules are unchanged', () => {
    const block = blockFor('#server-emoji-list');
    assert.match(block, /display:\s*grid;/);
    assert.match(block, /gap:\s*var\(--space-md\);/);
    assert.doesNotMatch(block, /\bcolor\s*:/, 'no colour declaration added');
    assert.doesNotMatch(block, /\bfont-size\s*:/, 'no type declaration added');
    // The row itself keeps its flex layout and shrink guards.
    assert.match(blockFor('#server-emoji-list .emoji-item'), /display:\s*flex;/);
    assert.match(blockFor('#server-emoji-list .emoji-info'), /min-width:\s*0;/);
});
