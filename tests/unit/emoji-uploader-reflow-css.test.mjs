/**
 * WCAG 1.4.10 reflow guard for server-emoji uploader names in server settings.
 *
 * `#server-emoji-list` is a grid of `.emoji-item` flex rows: preview avatar /
 * `.emoji-info` text column / `.emoji-actions` (Copy + Delete icon buttons).
 * loadServerEmojis() interpolates the server-supplied `e.uploader_username`
 * into `.emoji-uploader` inside the shrinkable `.emoji-info` column. That
 * column has `min-width: 0`, but the uploader span had no line/clip rule of
 * its own, so a username arriving as one unbreakable token painted out of the
 * column and over the sibling action buttons at the 320px CSS width produced
 * by 400% zoom. Give it the same single-line ellipsis its sibling `.emoji-name`
 * uses. Geometry only -- colours, type and spacing are untouched.
 *
 * Reads source directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/servers.css', import.meta.url)),
    'utf8',
);
const js = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('server settings renders the server-supplied uploader username into .emoji-uploader', () => {
    assert.match(
        js,
        /class="emoji-uploader">by \$\{escapeHtml\(e\.uploader_username \|\| 'Unknown'\)\}/,
        'the uploader element carries the server-supplied e.uploader_username',
    );
});

test('emoji row keeps its flex layout, shrinkable info column and sibling actions', () => {
    assert.match(blockFor('#server-emoji-list .emoji-item'), /display:\s*flex\b/);
    assert.match(blockFor('#server-emoji-list .emoji-info'), /flex:\s*1\b/);
    assert.match(blockFor('#server-emoji-list .emoji-info'), /min-width:\s*0\b/);
    assert.match(blockFor('#server-emoji-list .emoji-actions'), /display:\s*flex\b/);
});

test('a long unbreakable uploader name ellipsizes instead of covering the row actions', () => {
    const uploader = blockFor('#server-emoji-list .emoji-uploader');
    assert.match(uploader, /min-width:\s*0\b/, 'allow the name to shrink below its min-content width');
    assert.match(uploader, /white-space:\s*nowrap\b/, 'keep the uploader on one line');
    assert.match(uploader, /overflow:\s*hidden\b/, 'clip the overflowing glyphs');
    assert.match(uploader, /text-overflow:\s*ellipsis\b/, 'show an ellipsis for the clipped tail');
});

test('the fix is geometry-only: uploader typography is unchanged', () => {
    const uploader = blockFor('#server-emoji-list .emoji-uploader');
    assert.match(uploader, /display:\s*block\b/);
    assert.match(uploader, /font-size:\s*var\(--text-xs\)\s*;/);
    assert.match(uploader, /color:\s*var\(--text-muted\)\s*;/);
});
