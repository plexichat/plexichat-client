/**
 * PlexiScribe legacy dialog action rows layout guard.
 *
 * dialogs.js puts each dialog's submit/Cancel pair (Insert/Cancel for the
 * table, image and link dialogs; Apply/Cancel for the table-properties
 * dialog) in a .find-replace-actions row, and the Find/Replace dialog
 * uses the same class for its button groups. No CSS rule laid that row
 * out, and the inline-flex .ribbon-btn buttons are concatenated in the
 * markup with no whitespace between them, so they rendered flush-touching
 * -- unlike the sibling .plexiscribe-form-actions row (flex, 8px gap).
 * The row is now a wrapping flex row with an 8px gap in plexiscribe.css.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscribe.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscribe/dialogs.js');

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

test('insert dialogs still emit Insert/Cancel in one actions row', () => {
    for (const insertId of ['plexiscribe-image-insert', 'plexiscribe-link-insert', 'plexiscribe-table-insert']) {
        const rowAt = js.indexOf('<div class="find-replace-actions">');
        assert.ok(rowAt !== -1, 'the actions row still exists');
        const insertAt = js.indexOf(insertId);
        assert.ok(insertAt > rowAt, `${insertId} is after an actions row opens`);
        const cancelAt = js.indexOf('id="plexiscribe-dialog-close"', insertAt);
        assert.ok(cancelAt > insertAt, `${insertId} is paired with a Cancel button`);
        const row = js.slice(rowAt, cancelAt + 80);
        assert.match(row, /<div class="find-replace-actions">/, 'the pair is in an actions row');
    }
});

test('table-properties dialog still emits Apply/Cancel in one actions row', () => {
    const applyAt = js.indexOf('id="plexiscribe-table-apply"');
    assert.notEqual(applyAt, -1, 'the Apply button still exists');
    const row = js.slice(Math.max(0, applyAt - 120), applyAt + 240);
    assert.match(row, /find-replace-actions/, 'the Apply button is in an actions row');
    assert.match(row, /id="plexiscribe-dialog-close"/, 'the Cancel button follows Apply in the row');
});

test('find-replace actions row is a flex row with an 8px gap', () => {
    const blocks = blocksFor('.find-replace-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the actions row must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*8px\s*;/.test(b)),
        'the actions gap must match the sibling .plexiscribe-form-actions 8px gap',
    );
});

test('find-replace actions row wraps instead of overflowing at narrow widths', () => {
    const blocks = blocksFor('.find-replace-actions');
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\b/.test(b)),
        'the actions row must wrap so the buttons never push past the dialog edge',
    );
});
