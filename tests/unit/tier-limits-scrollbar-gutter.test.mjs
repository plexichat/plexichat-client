/**
 * Tier-limits tooltip scrollbar-gutter guard.
 *
 * `.tier-limits-list` is the tier-limits tooltip's scroll viewport:
 * `max-height: 300px; overflow-y: auto; padding: 8px 0` — zero horizontal
 * padding, so the rightmost row edge is the content edge. It also carries its
 * own 6px WebKit scrollbar (`::-webkit-scrollbar { width: 6px }`). Each row is
 * a `justify-content: space-between` flex row with the value on the right.
 *
 * Without a reserved gutter, the first overflowing row pops that 6px bar in
 * and shifts every right-aligned value 6px to the left on classic-scrollbar
 * platforms; on overlay-scrollbar platforms the bar is painted over the
 * rightmost row content. `scrollbar-gutter: stable` reserves the gutter up
 * front and complements the existing custom-scrollbar styling.
 *
 * This test reads the stylesheet as text and asserts scalar/boolean facts
 * only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/profile.css', import.meta.url),
    'utf8',
);

const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in profile.css`);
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

const list = ruleFor(plain, '.tier-limits-list');
const scrollbar = ruleFor(plain, '.tier-limits-list::-webkit-scrollbar');
const row = ruleFor(plain, '.tier-limit-row');

test('tier limits list is a vertical scroll viewport with zero horizontal padding', () => {
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /padding:\s*8px\s+0\s*;/);
    assert.match(list, /max-height:\s*300px\s*;/);
});

test('tier limits list paints a 6px custom scrollbar', () => {
    assert.match(scrollbar, /width:\s*6px\s*;/);
});

test('right-aligned row values are what the 6px bar would displace', () => {
    assert.match(row, /justify-content:\s*space-between\s*;/);
});

test('tier limits list reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.tier-limits-list must declare "scrollbar-gutter: stable" so its 6px ' +
        'custom scrollbar never overlaps right-edge row content or shifts ' +
        'right-aligned values when it appears',
    );
});

test('the fix is gutter-only: desktop sizing and custom scrollbar stay intact', () => {
    assert.match(list, /max-height:\s*300px\s*;/);
    assert.match(scrollbar, /width:\s*6px\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
