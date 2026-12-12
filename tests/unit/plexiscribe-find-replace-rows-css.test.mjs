/**
 * PlexiScribe legacy dialog field-row layout guard.
 *
 * dialogs.js puts each dialog field (Find/Replace inputs, image and link
 * URL/text fields, table-properties fields) in a .find-replace-row that
 * pairs a <label> with its input. No CSS rule laid that row out, and the
 * label and field are concatenated in the markup with no whitespace
 * between them, so the field rendered flush against its label -- unlike
 * the sibling .find-replace-actions / .plexiscribe-form-actions rows
 * (flex, 8px gap). The row is now a flex row with an 8px gap in
 * plexiscribe.css.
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

test('legacy dialogs still emit label+field pairs in find-replace rows', () => {
    const rows = js.match(/<div class="find-replace-row">/g) || [];
    assert.ok(rows.length >= 8, 'the legacy dialogs still emit multiple field rows');
    // A label and its field share one row, concatenated with no whitespace.
    assert.match(
        js,
        /<div class="find-replace-row"><label[^>]*>[^<]*:<\/label>' \+\s*'<input/,
        'a field row still pairs its label directly with its input',
    );
    assert.match(
        js,
        /<div class="find-replace-row">' \+\s*'<label[^>]*>[^<]*:<\/label>' \+\s*'<input/,
        'the find/replace rows still pair a label directly with its input',
    );
});

test('find-replace field row is a flex row with an 8px gap', () => {
    const blocks = blocksFor('.find-replace-row');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the field row must lay its label and field out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*8px\s*;/.test(b)),
        'the field-row gap must match the sibling .find-replace-actions 8px gap',
    );
});
