/**
 * The channel list renders each channel name into an unclassed <span> in a
 * flex row (`createChannelItem`: `<span>${name}</span>${badgeHtml}`). A flex
 * item defaults to `min-width: auto`, so a long channel name cannot shrink and
 * instead overflows the 240px channel sidebar, pushing the unread-count badge
 * off-screen. The base `.channel-item` had no truncation rule at all.
 *
 * This asserts the single CSS rule that makes long channel names truncate with
 * an ellipsis instead of overflowing. String/scalar assertions only — no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in sidebar.css`);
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

test('channel name span truncates with an ellipsis instead of overflowing', () => {
    // Badges are excluded so they keep their own sizing; the name span is the
    // only `> span` child left.
    const block = ruleFor(source, '.channel-item > span:not(.unread-count-badge):not(.channel-muted-badge)');
    assert.match(block, /flex:\s*1\s*;/);
    assert.match(block, /min-width:\s*0\s*;/);
    assert.match(block, /white-space:\s*nowrap\s*;/);
    assert.match(block, /overflow:\s*hidden\s*;/);
    assert.match(block, /text-overflow:\s*ellipsis\s*;/);
});

test('the truncation rule does not target the unread badge', () => {
    assert.match(source, /\.channel-item\s*>\s*span:not\(\.unread-count-badge\)/);
});
