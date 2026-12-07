/**
 * Regression: the unread-messages divider (".last-read-divider", containing the
 * "— New —" label) was a flex row with a single flex:1 ::before rule and no
 * matching ::after. The one line consumed all free space, so the label was
 * pushed to the far right instead of being centred between two rules. Assert
 * the stylesheet gives the divider symmetric ::before / ::after rules.
 * Scalar CSS-text assertions only — no DOM, no happy-dom deep diff.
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

test('unread divider keeps its label centred between two equal rules', () => {
    const container = blockFor('.last-read-divider');
    assert.match(container, /display:\s*flex\b/, 'divider stays a flex row');

    const before = blockFor('.last-read-divider::before');
    const after = blockFor('.last-read-divider::after');

    assert.match(before, /flex:\s*1\b/, 'left rule fills available space');
    assert.match(after, /content:\s*''/, 'right rule has pseudo-element content');
    assert.match(after, /flex:\s*1\b/, 'right rule fills available space so the label is centred');
    assert.match(after, /height:\s*1px\b/, 'right rule matches the left rule thickness');
    assert.match(after, /background:\s*var\(--accent-ink\)/, 'right rule uses the same accent colour');
});
