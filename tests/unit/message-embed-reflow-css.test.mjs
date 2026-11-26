/**
 * Narrow-width reflow guard for user-controlled text inside message embeds.
 *
 * `.message-embed` clips its contents (`overflow: hidden`, `max-width: 450px`)
 * and `.embed-content` lays a thumbnail and `.embed-body` out in a flex row.
 * Embed titles, descriptions, footer text, link titles and field values all
 * come straight from message/embed metadata (escaped for XSS but otherwise
 * arbitrary), so a pasted URL/code token is a single unbreakable word.
 * `.embed-body` had no wrapping rule and, as a flex item, kept its min-content
 * width: the token widened the row past the card and was clipped, leaving the
 * tail unreachable at ~320px (WCAG 1.4.10 Reflow).
 *
 * Fix: scope a shrink + wrap rule to embed bodies so long tokens break inside
 * the card while ordinary word-spaced text is laid out exactly as before:
 *   min-width: 0;
 *   overflow-wrap: anywhere;
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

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

test('.message-embed .embed-body allows long unbroken tokens to wrap', () => {
    const block = blockFor('.message-embed .embed-body');
    assert.match(
        block,
        /overflow-wrap:\s*anywhere\b/,
        'embed text must break long URLs/code tokens into view at narrow widths',
    );
    assert.match(
        block,
        /min-width:\s*0\b/,
        'the flex child must be allowed to shrink below its min-content width',
    );
    assert.doesNotMatch(
        block,
        /white-space:\s*nowrap\b/,
        'nowrap would prevent overflow-wrap from taking effect',
    );
});

test('embed card clipping and flex layout are preserved', () => {
    const embed = blockFor('.message-embed');
    assert.match(embed, /overflow:\s*hidden\b/, 'card must keep clipping its contents');
    assert.match(embed, /max-width:\s*450px\b/, 'desktop card cap must stay');

    const content = blockFor('.embed-content');
    assert.match(content, /display:\s*flex\b/, 'thumbnail + body flex row must stay');
});
