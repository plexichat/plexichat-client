/**
 * PlexiStash share-panel search-row layout guard.
 *
 * workspace.js renderShareBody() appends the user-search input, the
 * permission select and the Grant-access .btn into the
 * .plexistash-share-searchrow div in a single append() call, with no
 * whitespace text nodes between them. No CSS rule laid that div out
 * (the panel body's flex-column gap only separates the share
 * sections from each other, and neither .form-input nor .btn carries
 * a margin), so the three controls rendered flush edge-to-edge --
 * unlike the sibling add/link rows .plexistash-grant-add and
 * .plexistash-share-link in the same sheet, which are flex rows with
 * a gap. The row is now a wrapping flex row with the same
 * var(--space-sm) gap as .plexistash-grant-row.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/suite/apps/plexistash/workspace.js');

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

test('share body still emits the search-row div and appends the three controls into it', () => {
    assert.match(
        js,
        /searchRow\.className = 'plexistash-share-searchrow';/,
        'renderShareBody still emits a search-row div',
    );
    assert.match(
        js,
        /searchRow\.append\(searchInput, perms, grantBtn\);/,
        'renderShareBody still appends input, permission select and Grant button into the row',
    );
    assert.match(
        js,
        /grantBtn\.className = 'btn btn-primary btn-sm';/,
        'the appended Grant action is still a .btn button',
    );
});

test('search-row div is a wrapping flex row with a var(--space-sm) gap', () => {
    const blocks = blocksFor('.plexistash-share-searchrow');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the search-row div must lay its controls out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\s*;/.test(b)),
        'the search-row must wrap instead of overflowing the share panel',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-sm\)\s*;/.test(b)),
        'the search-row gap must match the sibling grant/link rows spacing',
    );
});

test('sibling add and link rows keep their flex gap', () => {
    for (const selector of ['.plexistash-grant-add', '.plexistash-share-link']) {
        const blocks = blocksFor(selector);
        assert.ok(
            blocks.some((b) => /\bdisplay:\s*flex\b/.test(b) && /\bgap\s*:/.test(b)),
            `${selector} must stay a flex row with a gap`,
        );
    }
});
