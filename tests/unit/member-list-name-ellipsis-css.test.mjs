/**
 * Member-list row overflow guard for long display names.
 *
 * `.member-list-item` is a flex row: avatar / info / actions. `.member-info` is
 * the flex child holding `.member-name`, which inherits the base ellipsis
 * pattern (nowrap + overflow:hidden + text-overflow:ellipsis). With `flex: 1`
 * but the default `min-width: auto`, that child's automatic minimum size is its
 * min-content width -- the full untruncated, nowrap name -- so it refuses to
 * shrink and a long name pushes `.member-actions` (role badges / actions) out
 * of the row instead of ellipsizing.
 *
 * Fix: let the flex child shrink with `min-width: 0`, the same guard already
 * used by `.role-main`, `.role-info` and `.role-selection-item span` in this
 * stylesheet. The name's existing ellipsis can then take effect.
 *
 * Read the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MEMBERS_CSS = fileURLToPath(new URL('../../src/css/features/members.css', import.meta.url));
const css = fs.readFileSync(MEMBERS_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('member-list info flex child is shrinkable so a long name cannot push actions out', () => {
    const block = blockFor('.member-list-item .member-info');
    assert.match(block, /flex:\s*1\b/, 'info child must still flex to fill the row');
    assert.match(block, /min-width:\s*0\b/,
        'min-width: 0 lets the child shrink below its nowrap min-content width');
});

test('member name keeps the existing ellipsis pattern once the child can shrink', () => {
    const block = blockFor('.member-name');
    assert.match(block, /white-space:\s*nowrap\b/);
    assert.match(block, /overflow:\s*hidden\b/);
    assert.match(block, /text-overflow:\s*ellipsis\b/);
});
