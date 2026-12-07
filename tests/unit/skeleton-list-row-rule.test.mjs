/**
 * `createSkeleton({ shape: 'list' })` (src/js/ui/skeleton-loader.js) emits a
 * `.pcx-skeleton-list-row` per placeholder row. That class had no CSS rule in
 * the committed tree. Assert the rule exists and is token-based, and that the
 * loader really emits the class. String/scalar assertions only: no happy-dom
 * and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/skeleton.css', import.meta.url)),
    'utf8',
);
const LOADER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/ui/skeleton-loader.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('list skeleton row class is emitted by the application loader', () => {
    assert.match(LOADER, /pcx-skeleton-list-row/,
        'the loader must actually emit the class the rule targets');
});

test('pcx-skeleton-list-row has its own rule with token-based spacing', () => {
    const block = blockFor('.pcx-skeleton-list-row');
    assert.match(block, /var\(--space-xs\)/,
        'row spacing must come from the design token scale');
});

test('list-row rule introduces no bare low-contrast color', () => {
    const block = blockFor('.pcx-skeleton-list-row');
    assert.doesNotMatch(block, /#(?:[0-9a-f]{3}|[0-9a-f]{6})\b/i);
    assert.doesNotMatch(block, /\brgba?\(/);
});
