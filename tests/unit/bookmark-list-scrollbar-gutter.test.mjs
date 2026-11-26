/**
 * Bookmark-list scrollbar-gutter guard.
 *
 * `#bookmarks-list.feature-list` is the bookmarks scroll viewport:
 * `max-height: 60vh; overflow-y: auto; padding: 0` — zero horizontal padding,
 * so each row's right edge is the content edge. Every row ends in a
 * `.feature-item-remove` button (`flex-shrink: 0`) pushed to the right by the
 * `flex: 1` content column, i.e. right-aligned, flex-end content. The app
 * paints a global 6px WebKit scrollbar (`utilities/effects.css`) at that edge.
 *
 * Without a reserved gutter the first overflowing bookmark pops that 6px bar
 * in and shifts every right-aligned remove button 6px to the left on
 * classic-scrollbar platforms; on overlay-scrollbar platforms the bar is
 * painted over the rightmost row edge. `scrollbar-gutter: stable` reserves the
 * gutter up front without changing the desktop sizing or the row layout.
 *
 * This test reads the stylesheet as text and asserts scalar/boolean facts
 * only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/bookmarks.css', import.meta.url),
    'utf8',
);

const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in bookmarks.css`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const list = ruleFor(plain, '#bookmarks-list.feature-list');
const row = ruleFor(plain, '#bookmarks-list .feature-list-item');
const remove = ruleFor(plain, '#bookmarks-list .feature-item-remove');
const content = ruleFor(plain, '#bookmarks-list .feature-item-content');

test('bookmark list is a height-bounded vertical scroll viewport with zero horizontal padding', () => {
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /padding:\s*0\s*;/);
    assert.match(list, /max-height:\s*60vh\s*;/);
});

test('rows end in a right-aligned remove control pushed by a flex:1 content column', () => {
    assert.match(row, /display:\s*flex\s*;/);
    assert.match(content, /flex:\s*1\s*;/);
    assert.match(remove, /flex-shrink:\s*0\s*;/);
});

test('bookmark list reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '#bookmarks-list.feature-list must declare "scrollbar-gutter: stable" ' +
        'so the global 6px scrollbar never overlaps the right-edge remove ' +
        'buttons or shifts them when it appears',
    );
});

test('the fix is gutter-only: zero padding and desktop sizing stay intact', () => {
    assert.match(list, /padding:\s*0\s*;/);
    assert.match(list, /max-height:\s*60vh\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
