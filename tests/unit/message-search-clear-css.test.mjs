/**
 * Guard for the message-search clear affordance styling.
 *
 * The clear button carries the global `.icon-btn` class, whose
 * `display: inline-flex` outranks the UA `[hidden] { display: none }` rule.
 * Without an explicit `[hidden]` rule the button would stay permanently
 * visible even when the query is empty. The field is also a full-width
 * `.form-group input`, so the button must be absolutely positioned inside the
 * relatively-positioned input group with room reserved in the input padding.
 *
 * Read the stylesheet directly -- string/scalar assertions only, no DOM.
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

test('the clear button is parked at the right edge of the search field', () => {
    const block = blockFor('.search-modal-content .search-clear');
    assert.match(block, /position:\s*absolute\b/);
    assert.match(block, /right:\s*\d/);
    assert.match(block, /transform:\s*translateY\(/);
});

test('the clear button is hidden while the query is empty', () => {
    const block = blockFor('.search-modal-content .search-clear[hidden]');
    assert.match(block, /display:\s*none\b/);
});

test('the input reserves room for the clear button', () => {
    const block = blockFor('.search-modal-content .search-input-group input');
    assert.match(block, /padding-right:\s*\d+px\b/);
});
