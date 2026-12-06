/**
 * Guard for the vertical rhythm between a message's author row and its text.
 *
 * `.message-header` holds the author name (--text-sm) and timestamp
 * (--text-2xs) in an 8px (`--space-sm`) flex row. Its `margin-bottom` is the
 * only thing separating that row from the first line of `.message-text`.
 * The old value was a bare `2px` — a quarter of the row's own internal gap —
 * so message text read as cramped against the author name.
 *
 * The fix uses the existing `--space-2xs` (6px) token: clearly more breathing
 * room than 2px, but still tighter than the row's 8px internal gap so the
 * author and timestamp stay visually grouped.
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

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

test('.message-header separates the author row from text with a token, not a magic 2px', () => {
    const block = blockFor('.message-header');
    assert.match(block, /margin-bottom:\s*var\(--space-2xs\)/);
    assert.doesNotMatch(block, /margin-bottom:\s*2px\s*;/);
});

test('.message-header keeps its internal author/timestamp gap', () => {
    const block = blockFor('.message-header');
    assert.match(block, /gap:\s*var\(--space-sm\)/);
});
