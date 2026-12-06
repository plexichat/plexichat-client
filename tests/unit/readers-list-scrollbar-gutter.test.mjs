/**
 * Message "Read By" readers-list scrollbar-gutter guard.
 *
 * `.readers-list` is the readers modal's height-bounded scroll viewport:
 * `max-height: 350px; overflow-y: auto`. Each `.reader-item` is a flex row
 * with a `flex-shrink: 0` avatar and a `.reader-name` that ellipsises
 * (`min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space:
 * nowrap`). The app paints a global 6px WebKit scrollbar
 * (utilities/effects.css) and the list only has 4px of right padding. Without
 * a reserved gutter the bar pops in on first overflow and reflows the flex
 * content / ellipsised name by 6px on classic-scrollbar platforms, or paints
 * over the right padding / reader name on overlay ones.
 *
 * `scrollbar-gutter: stable` reserves the gutter up front; gutter-only, no
 * sizing or row-layout change. This test reads the stylesheet as text and
 * asserts scalar/boolean facts only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const marker = `${selector} {`;
    let at = css.indexOf(`\n${marker}`);
    if (at === -1) at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in messages.css`);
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

const list = ruleFor(plain, '.readers-list');
const item = ruleFor(plain, '.reader-item');
const name = ruleFor(plain, '.reader-name');

test('readers list is a height-bounded vertical scroll viewport', () => {
    assert.match(list, /max-height:\s*350px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
});

test('rows are flex with an ellipsised, shrinkable reader name', () => {
    assert.match(item, /display:\s*flex\s*;/);
    assert.match(name, /min-width:\s*0\s*;/);
    assert.match(name, /text-overflow:\s*ellipsis\s*;/);
    assert.match(name, /white-space:\s*nowrap\s*;/);
});

test('readers list reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '.readers-list must declare "scrollbar-gutter: stable" so the ' +
        'global 6px scrollbar never reflows the flex row / ellipsised name ' +
        'or paints over the right padding when a long reader list overflows',
    );
});

test('the fix is gutter-only: the 350px cap and row layout stay intact', () => {
    assert.match(list, /max-height:\s*350px\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(item, /display:\s*flex\s*;/);
    assert.match(name, /text-overflow:\s*ellipsis\s*;/);
    assert.doesNotMatch(list, /width:\s*\d+px\s*;/);
});
