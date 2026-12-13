/**
 * Application editor form-actions row layout guard.
 *
 * settings.html puts the Create/Edit Application form's Cancel / Save
 * buttons in `.form-actions` inside #app-form, but the only rule for
 * that class (features/servers.css) sets a top margin -- no display
 * or gap. The two inline-flex .btn buttons were therefore separated
 * solely by the collapsible whitespace between them in the markup
 * (~4px), unlike the sibling .modal-actions row (flex, var(--space-3)
 * gap), the AutoMod editor row (#automod-editor-section) and the
 * scheduled-message form row, which already scope a flex row with a
 * token gap. servers.css now scopes the same treatment to
 * #app-form .form-actions, wrapping at narrow widths.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/servers.css').replace(/\/[\s\S]*?\*\//g, '');
const html = read('../../src/settings.html');

/** All declaration blocks for an exact selector (comments stripped). */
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

test('application form still emits Cancel/Save in one form-actions row', () => {
    const formAt = html.indexOf('id="app-form"');
    assert.notEqual(formAt, -1, 'the application form still exists');
    const cancelAt = html.indexOf('id="cancel-app-btn"');
    assert.notEqual(cancelAt, -1, 'the Cancel button still exists');
    assert.ok(cancelAt > formAt, 'the Cancel button is inside the application form');
    const rowAt = html.lastIndexOf('<div class="form-actions">', cancelAt);
    assert.ok(rowAt > formAt, 'the form-actions row opens inside the application form');
    const row = html.slice(rowAt, cancelAt + 400);
    assert.match(row, /id="cancel-app-btn"/, 'the Cancel button is in the form-actions row');
    assert.match(row, /id="save-app-btn"/, 'the Save button is in the form-actions row');
});

test('application form-actions row is a flex row with the shared gap token', () => {
    const blocks = blocksFor('#app-form .form-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the actions row must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the actions gap must use the shared --space-md token',
    );
});

test('application form actions row wraps instead of overflowing at narrow widths', () => {
    const blocks = blocksFor('#app-form .form-actions');
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\b/.test(b)),
        'the actions row must wrap so the nowrap buttons never push past the panel edge',
    );
});
