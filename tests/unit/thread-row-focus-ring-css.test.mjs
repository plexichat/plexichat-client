/**
 * Keyboard focus visibility for thread-list rows inside the scrolling pane.
 *
 * src/js/features/thread.js renders each thread as a `role="button"`
 * `.thread-row`, and thread-roving-tabindex.js keeps exactly one row in the
 * Tab order. `#threads-list` is an `overflow-y: auto` scrollport with no
 * padding, and the row spans its full width, so the global outward
 * `:focus-visible` outline (2px at a 2px offset) is clipped at the scrollport
 * edges and covered by the neighbouring rows' backgrounds in between. The
 * only surviving cue was the shared `:hover` background, which is not a focus
 * indicator. Assert a layout-neutral inset ring instead, with the global
 * forced-colors CanvasText outline still authoritative.
 *
 * Scalar CSS/JS text assertions only - no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const css = read('../../src/css/features/channels.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/thread.js');
const roving = read('../../src/js/features/thread-roving-tabindex.js');
const reset = read('../../src/css/base/reset.css');

/**
 * Every declaration block of an exact `selector { ... }` rule (brace-balanced).
 * A selector can appear both in a grouped rule and in a rule of its own, so
 * the caller receives all of them.
 */
function blocksFor(source, selector) {
    const blocks = [];
    let from = 0;
    for (;;) {
        const at = source.indexOf(`\n${selector} {`, from);
        if (at === -1) return blocks;
        const open = source.indexOf('{', at);
        let depth = 0;
        let closed = false;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    blocks.push(source.slice(open + 1, i));
                    from = i;
                    closed = true;
                    break;
                }
            }
        }
        assert.equal(closed, true, `unbalanced block for ${selector}`);
    }
}

test('thread rows are keyboard-operable Tab stops', () => {
    assert.match(
        js,
        /<div class="thread-row" data-thread-id="\$\{[^}]+\}" role="button"/,
        'rows are role="button" controls',
    );
    assert.match(js, /row\.tabIndex = threadItemTabIndex\(/, 'the render path derives the row stop');
    assert.match(js, /setThreadListTabStops\(/, 'a window swap re-derives the row stop');
    assert.match(roving, /return isActive === true \? 0 : -1;/, 'exactly one row is tabbable');
});

test('the thread list clips the global outward outline at its edges', () => {
    const [list] = blocksFor(css, '.threads-list, .thread-messages');
    assert.ok(list, 'missing .threads-list scrollport rule');
    assert.match(list, /overflow-y:\s*auto\s*;/, 'the list is the scrollport');
    assert.doesNotMatch(list, /\bpadding(?:-[a-z]+)?\s*:/, 'no padding absorbs the 4px outward ring');
    const [row] = blocksFor(css, '.thread-row');
    assert.ok(row, 'missing .thread-row rule');
    assert.doesNotMatch(row, /\bmargin(?:-[a-z]+)?\s*:/, 'rows sit flush against the scrollport edge');
});

test('thread rows draw a layout-neutral inset keyboard ring', () => {
    const blocks = blocksFor(css, '.thread-row:focus-visible');
    const ring = blocks.find((body) =>
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/.test(body));
    assert.ok(ring, 'no .thread-row:focus-visible rule draws the inset ring');
    assert.match(ring, /outline:\s*none\s*;/, 'the clipped outward outline is suppressed');
    assert.equal(
        /\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(ring),
        false,
        'the ring changes no geometry',
    );
    assert.doesNotMatch(ring, /#[0-9a-fA-F]{3,8}\b|rgb\(/, 'the ring stays theme-aware');
});

test('pointer hover keeps the shared background cue', () => {
    assert.match(
        css,
        /\.thread-row:hover,\s*\.thread-row:focus-visible\s*\{[^}]*background:\s*var\(--surface-hover\)\s*;/,
        'hover/focus background is unchanged',
    );
});

test('forced-colors keeps the global CanvasText outline authoritative', () => {
    const fcAt = reset.indexOf('@media (forced-colors: active)');
    assert.notEqual(fcAt, -1, 'reset.css forced-colors block missing');
    const focusAt = reset.indexOf(':focus-visible', fcAt);
    assert.notEqual(focusAt, -1, 'no :focus-visible rule in the forced-colors block');
    const close = reset.indexOf('}', focusAt);
    assert.match(
        reset.slice(focusAt, close),
        /outline:\s*2px solid CanvasText\s*!important\s*;/,
        'the system-colour outline wins once the inset shadow is stripped',
    );
});
