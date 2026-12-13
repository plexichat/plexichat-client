/**
 * AutoMod editor form-actions row layout guard.
 *
 * The AutoMod editor section in server-settings-ui.js puts its Cancel /
 * Save Rule buttons in `.form-actions` inside #automod-editor-section, but
 * the only committed rule for that class (features/servers.css) sets a
 * top margin -- no display or gap. The two inline-flex .btn buttons were
 * separated solely by the collapsible whitespace between them in the JS
 * template string (~4px), unlike the sibling .modal-actions row (flex,
 * var(--space-3) gap) and the snippet/plexiscribe form-actions rows (flex
 * with a gap). servers.css now scopes a flex row with the shared gap
 * token to the editor's actions row, wrapping at narrow widths.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/servers.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-settings-ui.js');

/** All declaration blocks for an exact standalone selector (comments stripped). */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    let start;
    while ((start = css.indexOf(marker, from)) !== -1) {
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
}

test('automod editor still emits Cancel/Save Rule in one form-actions row', () => {
    const editorAt = js.indexOf('id="automod-editor-section"');
    assert.notEqual(editorAt, -1, 'the automod editor section still exists');
    const cancelAt = js.indexOf('id="cancel-automod-rule-btn"');
    assert.notEqual(cancelAt, -1, 'the Cancel button still exists');
    assert.ok(cancelAt > editorAt, 'the Cancel button is inside the editor section');
    const rowAt = js.lastIndexOf('<div class="form-actions">', cancelAt);
    assert.ok(rowAt > editorAt, 'the form-actions row opens inside the editor section');
    const row = js.slice(rowAt, cancelAt + 400);
    assert.match(row, /id="cancel-automod-rule-btn"/, 'the Cancel button is in the form-actions row');
    assert.match(row, /id="save-automod-rule-btn"/, 'the Save Rule button is in the form-actions row');
});

test('automod editor form-actions row is a flex row with the shared gap token', () => {
    const blocks = blocksFor('#automod-editor-section .form-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the actions row must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the actions gap must use the shared --space-md token',
    );
});

test('automod editor actions row wraps instead of overflowing at narrow widths', () => {
    const blocks = blocksFor('#automod-editor-section .form-actions');
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\b/.test(b)),
        'the actions row must wrap so the nowrap buttons never push past the panel edge',
    );
});
