/**
 * Scroll-to-bottom / "N new messages" pill anchoring regression.
 *
 * The control is built by message-scroller.js ensureScrollAffordances() as a
 * child of .messages-container, and that element is the message scrollport:
 * it ends where the composer begins and sits between the sidebars. The pill
 * used to be `position: fixed; bottom: 100px; right: 40px`, i.e. placed
 * against the viewport with magic offsets: it floated over the composer as
 * soon as the input grew (multi-line draft, reply/edit indicator), on mobile
 * it landed on the composer above the bottom nav, and it painted over the
 * members sidebar whenever that was open. It is now sticky inside the pane
 * with token offsets, so it stays pinned above the composer at every width
 * without measuring anything.
 *
 * Plain stylesheet assertions only - no DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const MESSAGES_CSS = stripComments(fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
));
const LAYOUT_CSS = stripComments(fs.readFileSync(
    fileURLToPath(new URL('../../src/css/layout/main-content.css', import.meta.url)),
    'utf8',
));
const RESET_CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/base/reset.css', import.meta.url)),
    'utf8',
);

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(source, needle) {
    const start = source.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return source.slice(open + 1, close);
}

const button = blockStartingWith(MESSAGES_CSS, '.scroll-to-bottom-btn');

test('the pill is anchored to the message pane, not the viewport', () => {
    assert.match(button, /position:\s*sticky\s*;/, 'sticky keeps it inside the scrollport');
    assert.doesNotMatch(button, /position:\s*fixed\s*;/, 'viewport anchoring is gone');
    assert.doesNotMatch(
        button,
        /(?:^|[\s;])right:\s*/,
        'horizontal placement comes from auto margins, not a viewport right offset',
    );
});

test('the pill keeps a token gap above the composer', () => {
    assert.match(button, /bottom:\s*var\(--space-md\)\s*;/, 'bottom uses the spacing token');
    assert.doesNotMatch(button, /bottom:\s*\d+px\s*;/, 'no magic bottom offset');
});

test('the pill shrink-wraps and stays at the inline end of the pane', () => {
    assert.match(button, /width:\s*max-content\s*;/, 'in-flow flex box must not span the pane');
    assert.match(
        button,
        /margin-inline:\s*auto\s+var\(--space-md\)\s*;/,
        'auto inline-start margin pushes it to the inline end (right in LTR, left in RTL) ' +
        'with a token gutter on the inline-end edge',
    );
    assert.doesNotMatch(
        button,
        /(?:^|[;\s])margin-(?:left|right)\s*:/,
        'physical side margins would pin the pill to the right in RTL too',
    );
});

test('the anchoring target really is the scrolling message pane', () => {
    const container = blockStartingWith(LAYOUT_CSS, '.messages-container');
    assert.match(container, /overflow-y:\s*auto\s*;/, 'messages container is the scrollport');
    assert.match(container, /position:\s*relative\s*;/, 'and establishes the pane box');
});

test('hidden and hover states are preserved', () => {
    const hidden = blockStartingWith(MESSAGES_CSS, '.scroll-to-bottom-btn.hidden');
    assert.match(hidden, /opacity:\s*0\s*;/);
    assert.match(hidden, /pointer-events:\s*none\s*;/);
    assert.match(hidden, /display:\s*flex\s*!important\s*;/);
    const hover = blockStartingWith(MESSAGES_CSS, '.scroll-to-bottom-btn:hover');
    assert.match(hover, /background:\s*var\(--bg-hover\)\s*;/);
    assert.match(hover, /transform:\s*translateY\(-2px\)\s*;/);
});

test('reduced motion still clamps the transition', () => {
    assert.match(RESET_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    assert.match(RESET_CSS, /transition-duration:\s*0\.01ms\s*!important/);
});
