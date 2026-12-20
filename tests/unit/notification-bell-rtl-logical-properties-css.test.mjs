/**
 * Notification bell RTL layout guard.
 *
 * The notification popover and its unread marker are anchored to the inline
 * end of their boxes, not to the physical right edge: the dropdown hangs off
 * the bell's inline-end corner, and every unread row reserves an inline-end
 * gutter for the 6px dot. Those edges were physical - `right: 0` on the
 * dropdown, a four-value `padding` shorthand whose right side was the dot
 * gutter, and `right: 10px` on the dot itself - which only matches the
 * writing direction while it is LTR. Under `dir=rtl` the bell moves to the
 * other side of the header while the dropdown stays pinned to the physical
 * right, and the dot is painted on the opposite edge from the gutter that
 * was reserved for it.
 *
 * Logical properties (`inset-inline-end`, `padding-inline`) resolve to the
 * identical declarations in LTR and follow the writing direction when it
 * flips, so this is a no-op for the current LTR-only UI and correct once a
 * direction is set.
 *
 * This test reads the stylesheet as text and asserts the rules/properties
 * exist; it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const HTML = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const JS = readFileSync(new URL('../../src/js/notifications.js', import.meta.url), 'utf8');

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

/** Declaration block for an exact selector prelude (first match). */
function ruleFor(css, selector) {
    const escaped = selector.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in header.css`);
    const open = css.indexOf('{', match.index);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

const dropdown = ruleFor(source, '.notification-dropdown');
const item = ruleFor(source, '.notification-item');
const unreadDot = ruleFor(source, '.notification-item.unread::after');

test('notification dropdown hangs off the bell inline-end corner', () => {
    assert.match(
        dropdown,
        /inset-inline-end:\s*0\s*;/,
        '.notification-dropdown must use inset-inline-end: 0 so it mirrors ' +
            'with the bell instead of staying pinned to the physical right',
    );
    assert.doesNotMatch(
        dropdown,
        /(?:^|[;\s])right\s*:/,
        'no physical right anchor may remain on the direction-bearing edge',
    );
    // Non-vacuity: the dropdown is real markup, not a dead selector.
    assert.match(HTML, /id="notification-dropdown"/);
});

test('notification row reserves its unread gutter on the inline end', () => {
    assert.match(
        item,
        /padding-inline:\s*var\(--space-3\) var\(--space-5\)\s*;/,
        '.notification-item must reserve the wider space-5 gutter on the ' +
            'inline end, where the unread dot is painted',
    );
    assert.match(
        item,
        /padding-block:\s*10px\s*;/,
        'the 10px vertical row padding must be preserved',
    );
    assert.doesNotMatch(
        item,
        /(?:^|[;\s])padding\s*:/,
        'no physical padding shorthand may remain: its right side would keep ' +
            'the gutter on the wrong edge under dir=rtl',
    );
    assert.doesNotMatch(item, /padding-(?:left|right)\s*:/);
});

test('unread dot sits in the reserved inline-end gutter', () => {
    assert.match(
        unreadDot,
        /inset-inline-end:\s*10px\s*;/,
        'the unread dot must anchor to the inline end, matching the gutter',
    );
    assert.doesNotMatch(
        unreadDot,
        /(?:^|[;\s])right\s*:/,
        'no physical right anchor may remain on the unread dot',
    );
    // Non-vacuity: the renderer really emits the `.unread` row state.
    assert.match(JS, /class="notification-item[^"]*unread/);
});
