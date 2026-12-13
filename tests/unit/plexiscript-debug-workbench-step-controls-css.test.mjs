/**
 * PlexiScript debug-workbench step-controls layout guard.
 *
 * debug-workbench.js renderStepControls() appends the Step into/over/out
 * and Resume buttons into .ps-wb-step-controls one after another, with
 * no whitespace text nodes between them. No CSS rule laid that strip
 * out, so the .btn buttons rendered flush against each other -- unlike
 * the sibling .ps-wb-watch-form in the same panel (watch-form fix
 * b4be4b3f), which is a flex row with a 4px gap. The strip is now a
 * flex row with the same 4px gap.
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

test('debug workbench still emits the step-controls strip and appends buttons into it', () => {
    assert.match(
        js,
        /<div class="ps-wb-step-controls"><\/div>/,
        'the workbench still emits an (initially empty) step-controls strip',
    );
    assert.match(
        js,
        /row\.appendChild\(btn\)/,
        'renderStepControls still appends each step button into the strip',
    );
    assert.match(
        js,
        /btn\.className = 'btn btn-sm ' \+ m\.cls/,
        'the appended step controls are still .btn buttons',
    );
});

test('step-controls strip is a flex row with a 4px gap', () => {
    const blocks = blocksFor('.ps-wb-step-controls');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the step-controls strip must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*4px\s*;/.test(b)),
        'the step-controls gap must match the sibling .ps-wb-watch-form 4px gap',
    );
});

test('sibling watch form keeps the same flex gap', () => {
    const blocks = blocksFor('.ps-wb-watch-form');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b) && /\bgap:\s*4px\s*;/.test(b)),
        'the sibling .ps-wb-watch-form row must stay a flex row with a 4px gap',
    );
});
