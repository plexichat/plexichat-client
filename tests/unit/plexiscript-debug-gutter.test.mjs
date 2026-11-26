/**
 * PlexiScript debug-workbench scrollbar-gutter guard.
 *
 * `.plexiscript-debug-bps/.plexiscript-debug-stack/.plexiscript-debug-vars`
 * are the debug workbench's scroll viewports: `max-height: 120px;
 * overflow: auto` with zero horizontal padding. Each breakpoint row is a
 * `justify-content: space-between` flex row whose `×` remove button sits at
 * the right edge with only 2px of padding. The global 6px WebKit scrollbar
 * (`utilities/effects.css`) paints at that edge.
 *
 * Without a reserved gutter the first overflowing breakpoint pops the bar in
 * and shifts every right-edge remove button 6px on classic-scrollbar
 * platforms, or paints over the button on overlay-scrollbar platforms.
 * `scrollbar-gutter: stable` reserves the gutter up front and complements the
 * custom-scrollbar styling without changing panel sizing or row layout.
 *
 * This test reads the stylesheet as text and asserts scalar/boolean facts
 * only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);

const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for the rule whose selector contains `token`. */
function ruleFor(css, token) {
    const at = css.indexOf(token);
    assert.notEqual(at, -1, `${token} not found in plexiscript.css`);
    const open = css.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block after ${token}`);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${token}`);
}

const list = ruleFor(plain, '.plexiscript-debug-bps');
const row = ruleFor(plain, '.plexiscript-debug-bp {');
const remove = ruleFor(plain, '.plexiscript-debug-bp-x');

test('debug viewport is a height-bounded vertical scroll container with zero horizontal padding', () => {
    assert.match(list, /max-height:\s*120px\s*;/);
    assert.match(list, /overflow:\s*auto\s*;/);
    assert.doesNotMatch(list, /padding(-right)?:[^;]*[1-9]/);
});

test('breakpoint rows push a right-edge remove button to the content edge', () => {
    assert.match(row, /justify-content:\s*space-between\s*;/);
    assert.match(remove, /padding:\s*0\s+2px\s*;/);
});

test('debug viewport reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.plexiscript-debug-bps/-stack/-vars must declare "scrollbar-gutter: stable" ' +
        'so the global 6px scrollbar never overlaps the right-edge breakpoint ' +
        'remove buttons or shifts them when it appears',
    );
});

test('the fix is gutter-only: the 120px cap and scroll behaviour stay intact', () => {
    assert.match(list, /max-height:\s*120px\s*;/);
    assert.match(list, /overflow:\s*auto\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
