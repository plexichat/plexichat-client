/**
 * Server bot / bot-request list row layout regression.
 *
 * renderServerBotsList() and renderBotRequestsList() in
 * src/js/modules/servers/parts/server-extras.js emit `.bots-list`
 * containers and `.bot-item` / `.bot-request-item` rows holding
 * `.bot-info` / `.request-info`, `.bot-name` and `.bot-actions` /
 * `.request-actions`. None of those container/row/info/actions classes had
 * a CSS rule anywhere in the committed cascade, so rows rendered as
 * unspaced stacked text and the Remove / Approve / Deny actions sat flush
 * against the labels. This guard keeps token-backed rules for the layout
 * classes present in servers.css. The remove/approve/deny button classes
 * are JS hooks on styled `.btn` variants, so they are not asserted here.
 *
 * Scalar CSS/JS text assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const serversCss = readFileSync(new URL('../../src/css/features/servers.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const extrasJs = readFileSync(new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url), 'utf8');
const cssPlain = serversCss.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = cssPlain.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = cssPlain.indexOf('{', start);
    const close = cssPlain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return cssPlain.slice(open + 1, close);
}

test('bot and bot-request lists emit the row layout classes', () => {
    assert.match(extrasJs, /class="bot-item"/, 'bot row is emitted');
    assert.match(extrasJs, /<div class="bot-info">/, 'bot info cluster is emitted');
    assert.match(extrasJs, /class="bot-name"/, 'bot name is emitted');
    assert.match(extrasJs, /<div class="bot-actions">/, 'bot actions cluster is emitted');
    assert.match(extrasJs, /class="bot-request-item"/, 'bot request row is emitted');
    assert.match(extrasJs, /<div class="request-info">/, 'request info cluster is emitted');
    assert.match(extrasJs, /<div class="request-actions">/, 'request actions cluster is emitted');
});

test('servers.css defines the bots-list container as a spaced column', () => {
    const block = blockStartingWith('.bots-list');
    assert.match(block, /display:\s*flex\s*;/, 'container is a flex column');
    assert.match(block, /flex-direction:\s*column\s*;/, 'rows stack vertically');
    assert.match(block, /gap:\s*var\(--space-sm\)\s*;/, 'token-backed row gap');
});

test('bot and bot-request rows use the themed flex row layout', () => {
    for (const selector of ['.bot-item', '.bot-request-item']) {
        const block = blockStartingWith(selector);
        assert.match(block, /display:\s*flex\s*;/, `${selector} is a flex row`);
        assert.match(block, /align-items:\s*center\s*;/, `${selector} aligns its actions`);
        assert.match(block, /gap:\s*var\(--space-md\)\s*;/, `${selector} has token-backed gap`);
        assert.match(block, /border:\s*1px solid var\(--border\)\s*;/, `${selector} has a themed edge`);
        assert.match(block, /background:\s*var\(--bg-secondary\)\s*;/, `${selector} has a themed surface`);
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, 'no hardcoded colour');
    }
});

test('info clusters shrink and actions stay off the labels', () => {
    for (const selector of ['.bot-info', '.request-info']) {
        const block = blockStartingWith(selector);
        assert.match(block, /display:\s*flex\s*;/, `${selector} is a flex cluster`);
        assert.match(block, /flex:\s*1\s+1\s+12rem\s*;/, `${selector} grows into free space but keeps a readable basis`);
        assert.match(block, /min-width:\s*0\s*;/, `${selector} can shrink instead of overflowing`);
    }
    for (const selector of ['.bot-actions', '.request-actions']) {
        const block = blockStartingWith(selector);
        assert.match(block, /display:\s*flex\s*;/, `${selector} lays out its buttons`);
        assert.match(block, /gap:\s*var\(--space-sm\)\s*;/, `${selector} has token-backed button gap`);
        assert.match(block, /flex-shrink:\s*0\s*;/, `${selector} is not squeezed by long labels`);
    }
});

test('bot name and request reason use themed ink tokens', () => {
    const name = blockStartingWith('.bot-name');
    assert.match(name, /font-weight:\s*var\(--weight-semibold\)\s*;/, 'bot name is emphasised');
    assert.match(name, /color:\s*var\(--text-primary\)\s*;/, 'bot name uses primary ink');
    const reason = blockStartingWith('.request-reason');
    assert.match(reason, /color:\s*var\(--text-secondary\)\s*;/, 'request reason uses secondary ink');
});

test('long bot names and request reasons wrap inside the row instead of escaping it', () => {
    // .bot-name / .request-app-name / .request-reason are flex items of
    // .bot-info / .request-info (min-width: 0 on the cluster only). With
    // the default min-width: auto an unbroken user-authored token sets
    // the item's min-content size and paints over the non-shrinking
    // actions at narrow pane widths. overflow-wrap: anywhere gives the
    // token a wrap opportunity without ellipsizing text an admin must read.
    const name = blockStartingWith('.bot-name');
    assert.match(name, /overflow-wrap:\s*anywhere\s*;/, 'bot name / request app id can wrap mid-token');
    assert.doesNotMatch(name, /white-space:\s*nowrap\s*;/, 'bot name is not forced onto one line');
    const reason = blockStartingWith('.request-reason');
    assert.match(reason, /overflow-wrap:\s*anywhere\s*;/, 'request reason can wrap mid-token');
    assert.doesNotMatch(reason, /white-space:\s*nowrap\s*;/, 'request reason is not forced onto one line');
});

test('narrow rows drop the actions below the info instead of crushing it', () => {
    // Beyond name/reason wrapping: the row itself never wrapped and the
    // info cluster used `flex: 1` (a 0% basis), so at narrow pane widths
    // the non-shrinking Approve/Deny group kept the first line and the
    // info column collapsed toward zero, wrapping the request reason
    // word-by-word. The row now wraps and the info basis is its readable
    // floor, so the action group drops to its own line, right-aligned,
    // while wider rows keep the single-line layout (flex-grow: 1).
    for (const selector of ['.bot-item', '.bot-request-item']) {
        const block = blockStartingWith(selector);
        assert.match(block, /flex-wrap:\s*wrap\s*;/, `${selector} can drop its actions to a new line`);
    }
    for (const selector of ['.bot-actions', '.request-actions']) {
        const block = blockStartingWith(selector);
        assert.match(block, /margin-left:\s*auto\s*;/, `${selector} stays right-aligned when dropped`);
    }
});

test('narrower rows cap the actions group so its buttons wrap inside it', () => {
    // Past the drop-to-own-line width: `flex-shrink: 0` sizes the group
    // to its max-content (Approve + Deny on one line), so its internal
    // `flex-wrap: wrap` never engaged and at pane widths narrower than
    // that pair the nowrap `.btn` labels painted past the row. Capping
    // the group at the row width lets the buttons stack inside it;
    // `justify-content: flex-end` (a no-op at max-content, where there
    // is no free space inside) keeps each stacked button right-aligned
    // like the dropped line.
    for (const selector of ['.bot-actions', '.request-actions']) {
        const block = blockStartingWith(selector);
        assert.match(block, /max-width:\s*100%\s*;/, `${selector} can never exceed the row width`);
        assert.match(block, /justify-content:\s*flex-end\s*;/, `${selector} right-aligns internally wrapped buttons`);
        assert.match(block, /flex-wrap:\s*wrap\s*;/, `${selector} wraps its buttons under the cap`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--space-sm', '--space-md', '--border', '--radius', '--bg-secondary', '--weight-semibold', '--text-primary', '--text-secondary']) {
        assert.match(variablesCss, new RegExp(`${token}:`), `${token} is defined`);
    }
});
