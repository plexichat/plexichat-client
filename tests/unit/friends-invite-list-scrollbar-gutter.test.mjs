/**
 * Invite-friends list scrollbar-gutter guard.
 *
 * `.friends-invite-list` is the invite modal's height-bounded scroll viewport:
 * `max-height: 300px; overflow-y: auto`. Each `.friend-invite-item` row is a
 * flex row whose `flex: 1` `.friend-invite-name` pushes the sibling
 * `.invite-friend-btn` hard to the right edge. The app paints a global 6px
 * WebKit scrollbar (utilities/effects.css). Without a reserved gutter the bar
 * pops in on first overflow and shifts the button 6px on classic-scrollbar
 * platforms, or paints over the right padding on overlay platforms.
 *
 * `scrollbar-gutter: stable` reserves the gutter up front; gutter-only, no
 * sizing or row-layout change. This test reads the stylesheet as text and
 * asserts scalar/boolean facts only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/channels.css', import.meta.url),
    'utf8',
);
const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const marker = `${selector} {`;
    let at = css.indexOf(`\n${marker}`);
    if (at === -1) at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in channels.css`);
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

const list = ruleFor(plain, '.friends-invite-list');
const row = ruleFor(plain, '.friend-invite-item');
const name = ruleFor(plain, '.friend-invite-name');

test('invite list is a height-bounded vertical scroll viewport', () => {
    assert.match(list, /max-height:\s*300px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
});

test('rows right-align the invite button via a flex:1 name', () => {
    assert.match(row, /display:\s*flex\s*;/);
    assert.match(name, /flex:\s*1\b/);
});

test('invite list reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.friends-invite-list must declare "scrollbar-gutter: stable" so the ' +
        'global 6px scrollbar never shifts the right-edge Invite button when ' +
        'a long friend list overflows',
    );
});

test('the fix is gutter-only: the 300px cap and row layout stay intact', () => {
    assert.match(list, /max-height:\s*300px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(row, /display:\s*flex\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
