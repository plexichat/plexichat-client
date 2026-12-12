/**
 * PlexiScript debug-workbench watch-form layout guard.
 *
 * debug-workbench.js puts the watch-expression input and its Add submit
 * button in a .ps-wb-watch-form, concatenated in the markup with no
 * whitespace between them. No CSS rule laid that form out, so the button
 * rendered flush against the input -- unlike the sibling
 * .plexiscript-debug-watch-add row in the legacy debug panel
 * (debug-panel.js), which is a flex row with a 4px gap in plexiscribe's
 * sibling stylesheet plexiscript.css. The form is now a flex row with
 * the same 4px gap.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscript.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscript/debug-workbench.js');

/** All declaration blocks for an exact standalone selector (comments stripped). */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    let start;
    while ((start = css.indexOf(marker, from)) !== -1) {
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
}

test('debug workbench still emits input+button pair in the watch form', () => {
    assert.match(
        js,
        /<form class="ps-wb-watch-form">' \+\s*'<input[^>]*class="ps-wb-watch-input"/,
        'the watch form still wraps the expression input',
    );
    // The input and its Add button are concatenated with no whitespace.
    assert.match(
        js,
        /class="ps-wb-watch-input"[^>]*\/>' \+\s*'<button[^>]*>Add<\/button>/,
        'the expression input still pairs directly with its Add button',
    );
});

test('watch form is a flex row with a 4px gap', () => {
    const blocks = blocksFor('.ps-wb-watch-form');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the watch form must lay its input and button out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*4px\s*;/.test(b)),
        'the watch-form gap must match the sibling .plexiscript-debug-watch-add 4px gap',
    );
});

test('legacy debug-panel watch-add row keeps the same flex gap', () => {
    const blocks = blocksFor('.plexiscript-debug-watch-add');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b) && /\bgap:\s*4px\s*;/.test(b)),
        'the sibling watch-add row must stay a flex row with a 4px gap',
    );
});
