/**
 * PlexiSum conditional-format rule actions layout guard.
 *
 * panels-formatting.js renderRules() appends the up/down/Edit/Delete
 * .btn buttons into a .plexisum-format-rule-actions span one after
 * another, with no whitespace text nodes between them. No CSS rule
 * laid that span out (the parent .plexisum-format-rule-row gap only
 * separates the label from the span), so the .btn buttons rendered
 * flush against each other -- unlike the sibling action rows
 * .plexisum-comment-actions and .plexisum-filter-actions in the same
 * sheet, which are flex rows with a 6px gap. The span is now a flex
 * row with the same 6px gap.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexisum.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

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

test('formatting panels still emit the rule-actions span and append buttons into it', () => {
    assert.match(
        js,
        /controls\.className = 'plexisum-format-rule-actions';/,
        'the formatting panel still emits a rule-actions span',
    );
    assert.match(
        js,
        /controls\.append\(/,
        'renderRules still appends the action buttons into the span',
    );
    assert.match(
        js,
        /action\('Edit', `Edit rule \$\{index \+ 1\}`, 'btn btn-secondary btn-sm'/,
        'the appended rule actions are still .btn buttons',
    );
    assert.match(
        js,
        /action\('Delete', `Delete rule \$\{index \+ 1\}`, 'btn btn-danger btn-sm'/,
        'the appended delete action is still a .btn-danger button',
    );
});

test('rule-actions span is a flex row with a 6px gap', () => {
    const blocks = blocksFor('.plexisum-format-rule-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the rule-actions span must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*6px\s*;/.test(b)),
        'the rule-actions gap must match the sibling action rows 6px gap',
    );
});

test('sibling action rows keep the same flex gap', () => {
    for (const selector of ['.plexisum-comment-actions', '.plexisum-filter-actions']) {
        const blocks = blocksFor(selector);
        assert.ok(
            blocks.some((b) => /\bdisplay:\s*flex\b/.test(b) && /\bgap:\s*6px\s*;/.test(b)),
            `${selector} must stay a flex row with a 6px gap`,
        );
    }
});
