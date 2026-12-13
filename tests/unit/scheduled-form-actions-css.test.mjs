/**
 * Create-scheduled form-actions row layout guard.
 *
 * showCreateScheduledMessageForm() (src/js/features/scheduled.js) puts the
 * Cancel/Schedule buttons in `.form-actions` inside #create-scheduled-form,
 * but the only committed rule for that class (features/servers.css) sets a
 * top margin -- no display or gap. The two inline-flex .btn buttons were
 * separated solely by the collapsible whitespace between them in the JS
 * template string (~4px), unlike the Date/Time row above them (flex,
 * var(--space-md) gap) and the sibling snippet/plexiscribe form-actions
 * rows (flex with a gap). bookmarks.css now scopes a flex row with the
 * same gap token to this form's actions row, wrapping at narrow widths.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/bookmarks.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/scheduled.js');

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

test('create-scheduled form still emits Cancel/Schedule in one form-actions row', () => {
    const formAt = js.indexOf("'create-scheduled-form'");
    assert.notEqual(formAt, -1, 'the create-scheduled form still exists');
    const form = js.slice(formAt, formAt + 3000);
    assert.match(form, /<div class="form-actions"[^>]*>/, 'the form-actions row still exists');
    assert.match(form, /id="cancel-sched-btn"/, 'the Cancel button is in the form');
    assert.match(form, /id="submit-sched-btn"/, 'the Schedule button is in the form');
});

test('scheduled form-actions row is a flex row with the shared gap token', () => {
    const blocks = blocksFor('#create-scheduled-form .form-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the actions row must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the actions gap must use the same token as the Date/Time row above it',
    );
});

test('scheduled actions row wraps instead of overflowing at narrow widths', () => {
    const blocks = blocksFor('#create-scheduled-form .form-actions');
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\b/.test(b)),
        'the actions row must wrap so the nowrap buttons never push past the dialog edge',
    );
});
