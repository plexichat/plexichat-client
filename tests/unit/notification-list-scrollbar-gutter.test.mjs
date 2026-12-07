/**
 * Notification dropdown list scrollbar-gutter guard.
 *
 * `.notification-list` is the notification-bell dropdown's height-bounded
 * scroll viewport: `max-height: 320px; overflow-y: auto`. Each
 * `.notification-item` is a flex row whose `flex: 1` `.notification-content`
 * holds ellipsised title/preview text and whose unread dot is pinned to the
 * right edge (`right: 10px`). The app paints a global 6px WebKit scrollbar
 * (utilities/effects.css). Without a reserved gutter the bar pops in on first
 * overflow and reflows the flex content by 6px on classic-scrollbar platforms,
 * or paints over the right padding / unread dot on overlay ones.
 *
 * `scrollbar-gutter: stable` reserves the gutter up front; gutter-only, no
 * sizing or row-layout change. This test reads the stylesheet as text and
 * asserts scalar/boolean facts only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url),
    'utf8',
);
const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const marker = `${selector} {`;
    let at = css.indexOf(`\n${marker}`);
    if (at === -1) at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in header.css`);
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

const list = ruleFor(plain, '.notification-list');
const item = ruleFor(plain, '.notification-item');
const content = ruleFor(plain, '.notification-content');

test('notification list is a height-bounded vertical scroll viewport', () => {
    assert.match(list, /max-height:\s*320px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
});

test('rows right-align content via a flex:1 column and a right-pinned unread dot', () => {
    assert.match(item, /display:\s*flex\s*;/);
    assert.match(content, /flex:\s*1\b/);
});

test('notification list reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.notification-list must declare "scrollbar-gutter: stable" so the ' +
        'global 6px scrollbar never reflows the flex content or covers the ' +
        'unread dot when a long notification list overflows',
    );
});

test('the fix is gutter-only: the 320px cap and row layout stay intact', () => {
    assert.match(list, /max-height:\s*320px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(item, /display:\s*flex\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
