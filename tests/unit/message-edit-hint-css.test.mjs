/**
 * Composer edit-mode shortcut hint CSS regression.
 *
 * messages.js emits `<span class="edit-hint">Enter to save &middot; Esc to
 * cancel</span>` inside `.edit-indicator`, but the committed stylesheet had no
 * `.edit-hint` rule anywhere: the hint inherited the indicator's 13px /
 * --text-secondary ink and so outranked the "Editing message" status label
 * (which is --text-muted). The fix scopes a token-backed de-emphasis rule to
 * the hint alone, leaving the indicator layout and the first span untouched.
 *
 * Scalar CSS-text assertions only — no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped, first match). */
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

test('composer edit hint has a dedicated token-backed rule', () => {
    const hint = blockFor('.edit-hint');
    assert.match(hint, /color:\s*var\(--text-muted\)\s*;/, 'hint must use the muted ink token');
    assert.match(hint, /font-size:\s*var\(--text-xs\)\s*;/, 'hint must step down to the small type token');
    assert.doesNotMatch(hint, /\bopacity\s*:/, 'no alpha dimming: it would push the hint below AA');
});

test('the surrounding edit indicator layout is preserved', () => {
    const indicator = blockFor('.reply-indicator, .edit-indicator');
    assert.match(indicator, /display:\s*flex\b/, 'indicator stays a flex row');
    assert.match(indicator, /gap:\s*8px\b/, 'indicator spacing stays');
    assert.match(indicator, /color:\s*var\(--text-secondary\)\s*;/, 'indicator base ink stays token-backed');
});
