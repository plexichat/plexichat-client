/**
 * Artifacts-list scroll-region guard — scalar CSS-text assertions only.
 *
 * `#artifacts-list` is the sole scroll region of the artifacts drawer:
 * `.artifacts-pane` is a flex column with `overflow: hidden` (header,
 * capability notice and controls pinned above it), and the list is its
 * final `flex: 1; overflow-y: auto` child with no `max-height`. Without
 * `min-height: 0` the flex item's automatic minimum size is its content
 * height, so a long artifact list grows past the pane instead of
 * scrolling inside it — the overflow-hidden pane then clips the tail
 * with no scroll path to it. `min-height: 0` lets the item shrink below
 * its content height so `overflow-y: auto` is the region that scrolls,
 * the same separation `.modal-body` already uses (modals.css).
 * No happy-dom DOM deep diff — plain string and attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/artifacts.css').replace(/\/\*[\s\S]*?\*\//g, '');
const appHtml = read('../../src/app.html');

/** Declaration block following an exact selector literal. */
function blockFor(selector) {
    const start = css.indexOf(selector);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

test('app HTML mounts the list inside the artifacts pane (non-vacuity)', () => {
    assert.match(appHtml, /<aside class="artifacts-pane hidden" id="artifacts-pane"/,
        'the pane shell must be rendered');
    assert.match(appHtml, /<div class="artifacts-list" id="artifacts-list" role="tabpanel"/,
        'the list must be rendered as the pane tabpanel');
});

test('pane is a clipped non-scrolling flex column, so the list must own scrolling', () => {
    const pane = blockFor('.artifacts-pane');
    assert.match(pane, /display:\s*flex\s*;/, 'pane must lay header/controls/list out as a column');
    assert.match(pane, /flex-direction:\s*column\s*;/);
    assert.match(pane, /overflow:\s*hidden\s*;/,
        'pane itself clips overflow; only the list can scroll');
    assert.doesNotMatch(pane, /overflow-y:\s*auto\s*;/, 'pane must not be a second scroll region');
});

test('list is the scroll region and can shrink below its content height', () => {
    const list = blockFor('.artifacts-list');
    assert.match(list, /flex:\s*1\s*;/, 'list must absorb the remaining pane height');
    assert.match(list, /min-height:\s*0\s*;/,
        'list must be allowed to shrink below content height instead of growing past the clipped pane');
    assert.match(list, /overflow-y:\s*auto\s*;/, 'list must be the scrollable region');
});

test('fix is min-height-only: list padding and pane geometry are unchanged', () => {
    const list = blockFor('.artifacts-list');
    assert.match(list, /padding:\s*12px\s*;/, 'list padding stays intact');
    assert.doesNotMatch(list, /(?:^|;)\s*(?:max-height|height|width)\s*:/,
        'no new sizing caps on the list (min-height: 0 is the fix, not a cap)');
    const pane = blockFor('.artifacts-pane');
    assert.match(pane, /width:\s*340px\s*;/, 'pane width stays intact');
    assert.doesNotMatch(list, /#[0-9a-fA-F]{3,8}\b|\bhsla?\(|\brgba?\(/,
        'no hard-coded colours in the list rule');
});
