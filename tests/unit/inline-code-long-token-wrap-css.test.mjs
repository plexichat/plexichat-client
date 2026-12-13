/**
 * Inline-code long-token overflow guard.
 *
 * Inline code carries arbitrary unbroken tokens (invite codes, base64
 * secrets, hashes, URLs, minified snippets). With the default
 * `overflow-wrap: normal` such a token keeps its full min-content width: in
 * a block it spills past the container, and as a flex/grid item it pins the
 * track wide enough that `min-width: 0` cannot shrink it. The affected
 * surfaces had been patched individually (settings.css `.manual-entry code`,
 * the attachment text preview, bookmark labels), so the shared chip in
 * base/typography.css is the right place for the guard.
 *
 * `anywhere` (not `break-word`) is required because only `anywhere` also
 * shrinks the min-content size. Fenced code blocks must keep
 * `white-space: pre` so they keep scrolling horizontally instead of wrapping.
 *
 * Static CSS assertions only - no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const TYPOGRAPHY = new URL('../../src/css/base/typography.css', import.meta.url);
const MESSAGES = new URL('../../src/css/features/messages.css', import.meta.url);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('base inline-code chip can wrap an unbroken token', () => {
    const block = blockFor(fs.readFileSync(TYPOGRAPHY, 'utf8'), 'code');
    assert.match(
        block,
        /overflow-wrap:\s*anywhere\s*;/,
        'inline code needs overflow-wrap:anywhere so long tokens cannot pin the layout',
    );
    assert.doesNotMatch(
        block,
        /overflow-wrap:\s*break-word\s*;/,
        'break-word does not shrink min-content, so flex/grid tracks can still overflow',
    );
});

test('fenced code blocks keep scrolling instead of wrapping', () => {
    const block = blockFor(fs.readFileSync(MESSAGES, 'utf8'), '.md-code-block code');
    assert.match(
        block,
        /white-space:\s*pre\s*;/,
        'pre must keep white-space:pre so overflow-wrap does not wrap code lines',
    );
});
