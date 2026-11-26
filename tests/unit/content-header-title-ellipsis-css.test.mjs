/**
 * Header title overflow guard for long channel names.
 *
 * `.content-header` is a fixed-height flex row: the channel name lives in
 * `#content-title` (an h3 inside `.content-header-title`, a flex child that
 * already has `min-width: 0`), and the header actions sit to its right. The
 * h3 had no overflow handling, so a long channel name wrapped and was clipped
 * by the fixed header height, or pushed into the action buttons.
 *
 * The sibling `.content-subtitle` already clips with an ellipsis. Apply the
 * same existing pattern to the title:
 *   white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HEADER_CSS = fileURLToPath(new URL('../../src/css/layout/header.css', import.meta.url));
const css = fs.readFileSync(HEADER_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('content-header-title stays shrinkable so the title can be constrained', () => {
    assert.match(blockFor('.content-header-title'), /min-width:\s*0\b/);
});

test('content-header h3 clips long channel names with an ellipsis', () => {
    const block = blockFor('.content-header h3');
    assert.match(block, /white-space:\s*nowrap\b/);
    assert.match(block, /overflow:\s*hidden\b/);
    assert.match(block, /text-overflow:\s*ellipsis\b/);
});
