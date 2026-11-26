/**
 * Channel-category headers are flex rows in the 240px channel sidebar and
 * their label is a server-controlled `<span>` (`<span>${category.name}</span>`
 * in renderChannelList). Flex items default to `min-width: auto`, so a long
 * name cannot shrink: it wraps into a tall header or widens the row and pushes
 * the add-channel button out of view. Truncate the label with an ellipsis,
 * mirroring the channel-name rule. String/scalar assertions only — no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in sidebar.css`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('category label truncates with an ellipsis instead of widening the sidebar', () => {
    const block = ruleFor(css, '.channel-category > span');
    assert.match(block, /flex:\s*1\s*;/);
    assert.match(block, /min-width:\s*0\s*;/);
    assert.match(block, /white-space:\s*nowrap\s*;/);
    assert.match(block, /overflow:\s*hidden\s*;/);
    assert.match(block, /text-overflow:\s*ellipsis\s*;/);
});

test('header stays a space-between flex row so the add-channel button stays right', () => {
    const block = ruleFor(css, '.channel-category');
    assert.match(block, /display:\s*flex\s*;/);
    assert.match(block, /justify-content:\s*space-between\s*;/);
});
