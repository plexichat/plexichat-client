/**
 * WCAG 1.4.10 reflow guard for the AutoMod rules table.
 *
 * server-automod.js renders each server-supplied rule name as the only content
 * of a `<strong>` in the Name cell of `.settings-table`. That table had no CSS
 * rule anywhere in the committed tree: with the default auto table layout a
 * long unbreakable name becomes the Name column's min-content width, the table
 * grows past the settings pane and the Edit/Delete buttons in the Actions
 * column are pushed off the visible area. The cells now carry an
 * `overflow-wrap: anywhere` wrap opportunity so the name breaks inside its
 * cell and the sibling row actions remain reachable.
 *
 * Read the stylesheet and renderer source directly — scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/servers.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-automod.js');

/** Declaration block for an exact selector (comments already stripped). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

test('AutoMod rules table still renders server names beside row actions', () => {
    assert.match(
        js,
        /<table class="settings-table"/,
        'the rules list is still a table',
    );
    assert.match(
        js,
        /<strong>\$\{escapeHtml\(rule\.name\)\}<\/strong>/,
        'server-supplied rule name is the Name cell content',
    );
    assert.match(
        js,
        /class="btn btn-danger btn-sm delete-rule-btn">Delete<\/button>/,
        'row actions remain sibling controls in the same row',
    );
});

test('rule name cells get a wrap opportunity so long tokens cannot widen the row', () => {
    const cell = blockFor('.settings-table td');
    assert.match(
        cell,
        /overflow-wrap:\s*anywhere\s*;/,
        'a long unbreakable name must break inside its cell instead of widening the table',
    );
});

test('the reflow fix is geometry-only', () => {
    const cell = blockFor('.settings-table td');
    assert.doesNotMatch(cell, /\bcolor\s*:/, 'no colour declarations');
    assert.doesNotMatch(cell, /\bbackground\s*:/, 'no fill declarations');
    assert.doesNotMatch(cell, /#[0-9a-fA-F]{3,8}\b/, 'no hard-coded colours');
});
