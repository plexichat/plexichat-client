/**
 * The PlexiStash file-manager sidebar is sticky navigation chrome: it has to
 * keep painting above the file grid that scrolls beneath it. With only
 * `position: sticky` and no z-index it sits at z-index:auto, so the later
 * main-content grid cell wins the stacking order wherever the surfaces meet
 * (that cell carries positioned, stacked content: selection checkbox
 * z-index:2, card menu wrap z-index:3, open card menu z-index:20). The sticky
 * sidebar can be covered by content scrolling under it. Give it the shared
 * --z-sticky step, the same token the launcher header and the mobile
 * content-header already use for sticky chrome.
 *
 * Plain-text CSS assertions only -- no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function blocksFor(selector) {
    const marker = `${selector} {`;
    const found = [];
    let from = 0;
    let start = css.indexOf(marker, from);
    while (start !== -1) {
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
        found.push(css.slice(open + 1, close));
        from = start + marker.length;
        start = css.indexOf(marker, from);
    }
    assert.ok(found.length > 0, `missing CSS rule: ${selector}`);
    return found;
}

// The base rule is the sticky one; responsive overrides switch it to static.
function stickySidebarBlock() {
    const blocks = blocksFor('.plexistash-sidebar').filter((b) => /position:\s*sticky\s*;/.test(b));
    assert.equal(blocks.length, 1, 'exactly one sticky .plexistash-sidebar rule expected');
    return blocks[0];
}

test('the file-manager sidebar is sticky at the top of its scroll container', () => {
    const block = stickySidebarBlock();
    assert.match(block, /position:\s*sticky\s*;/);
    assert.match(block, /top:\s*12px\s*;/);
});

test('the sticky sidebar uses the shared z-index token, not a magic number', () => {
    const block = stickySidebarBlock();
    assert.match(block, /z-index:\s*var\(--z-sticky\)\s*;/);
    assert.doesNotMatch(block, /z-index:\s*\d+\s*;/);

    const token = variables.match(/--z-sticky:\s*(\d+)\s*;/);
    assert.ok(token, 'missing --z-sticky in the shared z-index scale');
    assert.ok(Number(token[1]) > 0, '--z-sticky must lift the surface above content');
});
