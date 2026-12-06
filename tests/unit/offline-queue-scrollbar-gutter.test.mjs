/**
 * Offline-operation queue scrollbar-gutter guard.
 *
 * `.poff-list` is the offline queue's scroll viewport:
 * `max-height: 140px; overflow-y: auto; padding-left: 1.25rem` — it has a
 * left inset but zero right padding. Each `.poff-item` row is a flex row with
 * `padding: 0.2rem 0` (zero horizontal padding) and a `.poff-detail` column
 * carrying `margin-right: auto`, which pushes the trailing `.poff-retry-one`
 * button hard against the content edge. The app paints a global 6px WebKit
 * scrollbar (`utilities/effects.css`) at that edge.
 *
 * Without a reserved gutter the first queued operation pops that 6px bar in
 * and shifts every right-edge Retry button 6px on classic-scrollbar platforms,
 * or paints over the button on overlay-scrollbar platforms.
 * `scrollbar-gutter: stable` reserves the gutter up front; gutter-only, no
 * sizing or layout change.
 *
 * This test reads the stylesheet as text and asserts scalar/boolean facts
 * only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url),
    'utf8',
);

const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    // Anchor to a rule start so a descendant selector ending in the same token
    // (e.g. `.poff-item.is-failed .poff-detail`) cannot be mistaken for it.
    let at = css.indexOf(`\n${selector} {`);
    if (at === -1) at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in suite-workspace-fixes.css`);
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

const list = ruleFor(plain, '.poff-list');
const item = ruleFor(plain, '.poff-item');
const detail = ruleFor(plain, '.poff-detail');

test('offline queue is a height-bounded vertical scroll viewport with zero right padding', () => {
    assert.match(list, /max-height:\s*140px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /padding-left:\s*1\.25rem\s*;/);
    assert.doesNotMatch(list, /padding-right\s*:/);
    assert.doesNotMatch(list, /\bpadding\s*:/);
});

test('queue rows right-align a Retry control at the zero-padding content edge', () => {
    assert.match(item, /display:\s*flex\s*;/);
    assert.match(item, /padding:\s*0\.2rem\s+0\s*;/);
    assert.match(detail, /margin-right:\s*auto\s*;/);
});

test('offline queue reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.poff-list must declare "scrollbar-gutter: stable" so the global 6px ' +
        'scrollbar never overlaps or shifts the right-edge Retry buttons',
    );
});

test('the fix is gutter-only: 140px cap, scroll behaviour and left inset stay intact', () => {
    assert.match(list, /max-height:\s*140px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /padding-left:\s*1\.25rem\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
