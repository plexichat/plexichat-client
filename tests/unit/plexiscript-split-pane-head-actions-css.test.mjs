/**
 * PlexiScript split-pane head row layout guard.
 *
 * split-view-ui.js buildPaneElement() appends the pane label span and the
 * close button into .plexiscript-split-pane-head one after another, with
 * no whitespace text node between them. That head had no CSS rule
 * anywhere and the close button carries no margin, so it rendered
 * flush-touching the label -- unlike the sibling .plexiscript-split-head
 * strip in the same sheet, a flex row with a 4px gap. The head is now a
 * flex row with the same gap.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscript.css').replace(/\/[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscript/split-view-ui.js');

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

test('pane head still appends label then close button into one head row', () => {
    const fnAt = js.indexOf('function buildPaneElement(pane, index)');
    assert.notEqual(fnAt, -1, 'buildPaneElement still exists');
    const segment = js.slice(fnAt, js.indexOf('paneEl.appendChild(head)', fnAt));
    assert.match(
        segment,
        /head\.className = 'plexiscript-split-pane-head';/,
        'the pane label and close button sit in a split-pane-head row',
    );
    assert.match(segment, /head\.appendChild\(label\);/, 'the label is appended into the head row');
    assert.match(segment, /head\.appendChild\(closeBtn\);/, 'the close button is appended into the head row');
});

test('split-pane-head row is a flex row with the split-head 4px gap', () => {
    const blocks = blocksFor('.plexiscript-split-pane-head');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the split-pane-head row must lay its label and close button out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*4px\s*;/.test(b)),
        'the split-pane-head gap must match the sibling .plexiscript-split-head 4px gap',
    );
});

test('sibling split-head strip keeps the same flex gap', () => {
    const blocks = blocksFor('.plexiscript-split-head');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b) && /\bgap:\s*4px\s*;/.test(b)),
        '.plexiscript-split-head must stay a flex row with a 4px gap',
    );
});
