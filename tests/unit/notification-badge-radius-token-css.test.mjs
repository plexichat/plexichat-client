/**
 * Notification badge radius token guard.
 *
 * `.notification-badge` is the global notification-count pill. Its corner
 * radius was the literal `8px`, duplicating `--radius: 8px` from variables.css.
 * Binding the pill to that token preserves its geometry and keeps the radius
 * on the shared design scale.
 *
 * Static CSS string assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/badges.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('notification pill radius comes from the shared radius token', () => {
    const block = blockFor('.notification-badge');
    assert.match(block, /border-radius:\s*var\(--radius\)\s*;/,
        'notification badge radius must use the --radius token');
});

test('notification pill drops the hard-coded 8px radius', () => {
    const block = blockFor('.notification-badge');
    assert.doesNotMatch(block, /border-radius:\s*8px\s*;/,
        'the duplicated 8px literal must not remain on the pill');
});

test('--radius resolves to the previous 8px geometry', () => {
    assert.match(variables, /--radius:\s*8px\s*;/,
        'the token must keep the exact pre-existing 8px radius');
});

test('notification pill geometry and theming are unchanged', () => {
    const block = blockFor('.notification-badge');
    assert.match(block, /min-width:\s*16px\s*;/);
    assert.match(block, /height:\s*16px\s*;/);
    assert.match(block, /background:\s*var\(--error\)\s*;/);
    assert.match(block, /color:\s*var\(--bg-primary\)\s*;/);
});
