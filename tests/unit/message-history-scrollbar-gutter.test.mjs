/**
 * Message-history scrollbar gutter guard.
 *
 * `.messages-container` is the message-history scroll viewport. It is
 * `overflow-y: auto` with zero right padding, and the app paints a global 6px
 * scrollbar (`utilities/effects.css`). Without a reserved gutter that 6px bar
 * either overlaps the rightmost message content on overlay-scrollbar
 * platforms (macOS/mobile) or pops in on the first overflowing message and
 * shifts every row 6px on classic-scrollbar platforms.
 *
 * `scrollbar-gutter: stable` reserves the gutter permanently. It is a keyword
 * (no new magic value) and complements the existing global scrollbar styling.
 *
 * This test reads the stylesheet as text and asserts the rule/property exists;
 * it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/main-content.css', import.meta.url),
    'utf8',
);

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length - 1;
}

/** Declaration block for an exact selector prelude. */
function ruleFor(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in main-content.css`);
    const open = css.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

const messagesContainer = ruleFor(source, '.messages-container');

test('message history is the vertical scroll viewport', () => {
    assert.match(messagesContainer, /overflow-y:\s*auto\s*;/);
    // Zero right padding is why an unreserved scrollbar would touch content.
    assert.match(messagesContainer, /padding:\s*var\(--space-md\)\s+0\s+var\(--space-sm\)\s*;/);
});

test('message history reserves a stable scrollbar gutter', () => {
    assert.match(
        messagesContainer,
        /scrollbar-gutter:\s*stable\s*;/,
        '.messages-container must declare "scrollbar-gutter: stable" so the ' +
        '6px scrollbar never overlaps right-edge message content or shifts ' +
        'rows when it appears',
    );
});
