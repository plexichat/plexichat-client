/**
 * Narrow-viewport guard for the message-search modal scope row.
 *
 * `.modal-content` is `width: 90%; max-width: 440px` with 24px side gutters,
 * so on a ~320-360px viewport its content box is only ~240-276px wide. The
 * three scope chips ("This channel" / "This server" / "Everywhere", 12px text
 * with 10px side padding each) need more than that when forced onto one line.
 * Because `overflow-y: auto` computes `overflow-x` to `auto` too, the row used
 * to give the whole dialog a horizontal scrollbar. Wrapping the chips keeps
 * every scope reachable without sideways scrolling.
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const VOICE_CSS = fileURLToPath(new URL('../../src/css/features/voice.css', import.meta.url));
const css = fs.readFileSync(VOICE_CSS, 'utf8');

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

test('the search scope row is a wrapping flex row', () => {
    const block = blockFor('.search-modal-content .search-scope');
    assert.match(block, /display:\s*flex\b/);
    assert.match(block, /flex-wrap:\s*wrap\b/);
});

test('no scope rule forces the chips back onto one line', () => {
    assert.doesNotMatch(css, /\.search-scope[^{}]*\{[^}]*flex-wrap:\s*nowrap/);
});
