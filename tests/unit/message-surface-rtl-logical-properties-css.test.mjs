/**
 * Message surface RTL guard.
 *
 * A message row is read in the writing direction: the hover timestamp closes
 * the row at the inline end, the system-event pill and the reply reference
 * start at the inline start, poll options and the special-create menu align
 * their labels with the text, and the hover action rail plus the
 * jump-to-last-read pill float at the inline end of the message pane.
 *
 * Those edges were physical (`text-align: left/right`, `right: 16px`), which
 * only matches the writing direction while it is LTR. Under `dir=rtl` the
 * text starts at the right while `text-align: left` pins it back to the
 * physical left, and the action rail stays on the physical right - the
 * inline-start side - so it detaches from the end of the row it belongs to.
 *
 * Logical properties (`text-align: start/end`, `inset-inline-end`) resolve to
 * the identical declarations in LTR and follow the writing direction when it
 * flips, so this is a no-op for the current LTR-only UI and correct once a
 * direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const RENDERER_JS = readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
    'utf8',
);
const SCROLLER_JS = readFileSync(
    new URL('../../src/js/modules/messages/message-scroller.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude at the start of a rule. */
function blockFor(css, selector) {
    const marker = `\n${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('message action rail anchors to the inline end', () => {
    const block = blockFor(source, '.message-actions');
    assert.match(block, /inset-inline-end:\s*16px\s*;/);
    assert.doesNotMatch(
        block,
        /(?:^|[;\s])right\s*:/,
        'no physical right anchor may remain on the direction-bearing edge',
    );
    // Non-vacuity: the rail is real markup, not a dead selector.
    assert.match(RENDERER_JS, /class="message-actions"/);
});

test('jump-to-last-read pill anchors to the inline end', () => {
    const block = blockFor(source, '.jump-to-last-read-btn');
    assert.match(block, /inset-inline-end:\s*16px\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])right\s*:/);
    assert.match(SCROLLER_JS, /jump-to-last-read-btn/);
});

test('hover timestamp closes the row at the inline end', () => {
    const block = blockFor(source, '.message-hover-timestamp');
    assert.match(block, /text-align:\s*end\s*;/);
    assert.doesNotMatch(block, /text-align:\s*right\s*;/);
});

test('system-event pill aligns text to the inline start', () => {
    const block = blockFor(source, '.message-system-inner');
    assert.match(block, /text-align:\s*start\s*;/);
    assert.doesNotMatch(block, /text-align:\s*left\s*;/);
});

test('reply reference aligns text to the inline start', () => {
    const block = blockFor(source, '.message-reply-ref');
    assert.match(block, /text-align:\s*start\s*;/);
    assert.doesNotMatch(block, /text-align:\s*left\s*;/);
});

test('poll option labels align to the inline start', () => {
    // `.poll-option-button` appears in a shared selector list and in its own
    // rule, so collect every block that starts with the exact selector.
    const blocks = [];
    for (let at = source.indexOf('\n.poll-option-button {'); at !== -1;
        at = source.indexOf('\n.poll-option-button {', at + 1)) {
        const open = source.indexOf('{', at);
        blocks.push(source.slice(open + 1, source.indexOf('}', open)));
    }
    assert.ok(blocks.length >= 2, 'both poll-option-button rules are present');
    assert.ok(blocks.some((block) => /text-align:\s*start\s*;/.test(block)));
    for (const block of blocks) {
        assert.doesNotMatch(block, /text-align:\s*left\s*;/);
    }
});

test('special-create menu items align to the inline start', () => {
    const block = blockFor(source, '.special-create-popup .special-create-item');
    assert.match(block, /text-align:\s*start\s*;/);
    assert.doesNotMatch(block, /text-align:\s*left\s*;/);
});
