/**
 * WCAG 1.4.10 reflow guard for the server-bans moderation rows.
 *
 * `.ban-item` is a flex row (`.ban-info` + `.unban-btn`). `.ban-info` is a
 * flex column with the default `min-width: auto`, and `.ban-username` paints
 * the server-supplied display name with no shrink or truncation rule. A name
 * with no word breaks therefore sets the column's automatic minimum size to
 * the full string: the row widens past the viewport and clips the sibling
 * `Unban` control, with no way to scroll to it at 400% zoom.
 *
 * Fix: let the column shrink (`min-width: 0`) and give the name the standard
 * ellipsis pattern so it truncates inside the available track. Geometry only
 * -- colours, type and spacing are untouched.
 *
 * Reads the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CHANNELS_CSS = fileURLToPath(new URL('../../src/css/features/channels.css', import.meta.url));
const css = fs.readFileSync(CHANNELS_CSS, 'utf8');

/** All declaration blocks for an exact selector (comments stripped). */
function blocksFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    let start;
    while ((start = plain.indexOf(marker, from)) !== -1) {
        const open = plain.indexOf('{', start);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(plain.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
}

test('ban row keeps its space-between flex layout', () => {
    const block = blocksFor('.ban-item')[0];
    assert.match(block, /display:\s*flex\b/);
    assert.match(block, /justify-content:\s*space-between\b/);
});

test('ban info column is shrinkable so a long name cannot push Unban out', () => {
    const blocks = blocksFor('.ban-info');
    assert.ok(
        blocks.some((b) => /\bmin-width:\s*0\b/.test(b)),
        'min-width: 0 lets the column shrink below its unbreakable min-content width',
    );
});

test('banned member name truncates with an ellipsis once the column can shrink', () => {
    const blocks = blocksFor('.ban-username');
    assert.ok(blocks.some((b) => /\bwhite-space:\s*nowrap\b/.test(b)));
    assert.ok(blocks.some((b) => /\boverflow:\s*hidden\b/.test(b)));
    assert.ok(blocks.some((b) => /\btext-overflow:\s*ellipsis\b/.test(b)));
});
