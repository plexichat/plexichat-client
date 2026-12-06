/**
 * Spacing-token guard for the emoji management upload zone.
 *
 * `.emoji-upload-zone` pinned its inner padding to a bare `32px` while the
 * design system already defines `--space-8: 32px` in base/variables.css. The
 * declaration now uses var(--space-8), so the computed padding is unchanged
 * (32px) while the value tracks the shared spacing scale.
 *
 * Static CSS-text assertions only (strings/scalars): no happy-dom DOM
 * deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
);
const variables = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block of an exact `selector { ... }` rule. */
function ruleBlock(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.ok(open !== -1 && close > open, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('upload zone padding uses the spacing token, not a magic 32px', () => {
    const block = ruleBlock(css, '.emoji-upload-zone');
    assert.match(block, /padding:\s*var\(--space-8\)\s*;/);
    assert.doesNotMatch(block, /padding:\s*32px\b/);
});

test('the token resolves to the same 32px, so appearance is unchanged', () => {
    assert.match(variables, /--space-8:\s*32px\s*;/);
});

test('neighbouring upload-zone declarations are untouched', () => {
    const block = ruleBlock(css, '.emoji-upload-zone');
    assert.match(block, /border:\s*2px dashed var\(--border\)\s*;/);
    assert.match(block, /text-align:\s*center\s*;/);
    assert.match(block, /cursor:\s*pointer\s*;/);
});
