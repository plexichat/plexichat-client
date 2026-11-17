/**
 * Skip off-screen long-list rows without shifting the scroll position.
 *
 * Before: every channel, message, member and mention row was laid out and
 * painted even when it was hundreds of pixels outside the scrollport.
 *
 * After: rows use `content-visibility: auto` so the browser skips their
 * subtree, plus `contain-intrinsic-size: auto <length>` so an unrendered row
 * reserves the right space and the scrollbar does not jump. The `auto` keyword
 * makes the browser remember the real measured size after first render.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const next = read('src/css/themes/next.css');
const mentions = read('src/css/components/mentions.css');
const virtualList = read('src/js/modules/messages/message-virtual-list.js');

function blockFor(css, selector) {
    // Match the selector exactly: a plain indexOf would find ".message" inside
    // ".messages-container" and silently inspect the wrong block.
    const match = css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\function blockFor(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found`);') + '\\s*\\{'));
    assert.ok(match, `${selector} not found`);
    const at = match.index;
    const open = css.indexOf('{', at);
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

const ROWS = [
    [next, 'body.theme-next .channel-item', 36],
    [next, 'body.theme-next .message', 80],
    [next, 'body.theme-next .member-item', 44],
    [mentions, '.mention-item', 46],
];

for (const [css, selector, intrinsic] of ROWS) {
    test(`${selector} skips off-screen rendering with a stable intrinsic size`, () => {
        const block = blockFor(css, selector);
        assert.match(block, /content-visibility:\s*auto\s*;/);
        assert.match(block, new RegExp(`contain-intrinsic-size:\\s*auto\\s+${intrinsic}px\\s*;`));
    });
}

test('the message placeholder agrees with the virtual list height estimate', () => {
    const message = blockFor(next, 'body.theme-next .message');
    const estimate = Number(virtualList.match(/MESSAGE_HEIGHT_ESTIMATE:\s*(\d+)/)[1]);
    const intrinsic = Number(message.match(/contain-intrinsic-size:\s*auto\s+(\d+)px/)[1]);
    assert.equal(intrinsic, estimate, 'mismatched estimates would shift scrollTop across window swaps');
});

test('no rule permanently hides list content', () => {
    for (const [css] of ROWS) {
        assert.doesNotMatch(css, /content-visibility:\s*hidden/);
    }
});
