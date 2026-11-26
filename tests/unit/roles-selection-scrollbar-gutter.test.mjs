/**
 * Role-picker scrollbar-gutter guard.
 *
 * `.roles-selection-list` is the role picker's fixed-height scroll viewport:
 * `max-height: 300px; overflow-y: auto; padding: var(--space-xs)` (4px). Every
 * `.role-selection-item` row is a `justify-content: space-between` flex row:
 * a `flex: 1` label pushes a `flex-shrink: 0` checkbox hard to the right edge.
 * The app paints a global 6px WebKit scrollbar (utilities/effects.css). Because
 * 4px of right padding is narrower than the 6px bar, without a reserved gutter
 * the bar either paints over the checkbox on overlay-scrollbar platforms or
 * pops in on first overflow and shifts it 6px on classic-scrollbar platforms.
 *
 * `scrollbar-gutter: stable` reserves the gutter up front; gutter-only, no
 * sizing or row-layout change. This test reads the stylesheet as text and
 * asserts scalar/boolean facts only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);
const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    let at = css.indexOf(`\n${selector} {`);
    if (at === -1) at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in members.css`);
    if (css[at] === '\n') at += 1;
    const open = css.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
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

const list = ruleFor(plain, '.roles-selection-list');
const row = ruleFor(plain, '.role-selection-item');
const label = ruleFor(plain, '.role-selection-item span');
const checkbox = ruleFor(plain, '.role-selection-item input[type="checkbox"]');

test('role picker is a height-bounded vertical scroll viewport', () => {
    assert.match(list, /max-height:\s*300px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /padding:\s*var\(--space-xs\)\s*;/);
});

test('rows right-align a flex-shrink:0 checkbox via a flex:1 label', () => {
    assert.match(row, /display:\s*flex\s*;/);
    assert.match(row, /justify-content:\s*space-between\s*;/);
    assert.match(label, /flex:\s*1\s*;/);
    assert.match(checkbox, /flex-shrink:\s*0\s*;/);
});

test('role picker reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.roles-selection-list must declare "scrollbar-gutter: stable" so the ' +
        'global 6px scrollbar never overlaps the right-edge row checkbox or ' +
        'shifts it when a long role list overflows',
    );
});

test('the fix is gutter-only: the 300px cap, padding and row layout stay intact', () => {
    assert.match(list, /max-height:\s*300px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /padding:\s*var\(--space-xs\)\s*;/);
    assert.match(row, /justify-content:\s*space-between\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
