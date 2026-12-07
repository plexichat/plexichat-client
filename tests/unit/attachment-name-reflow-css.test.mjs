/**
 * WCAG 1.4.10 reflow guard for attachment filenames in a clipped card.
 *
 * `.attachment` is a `max-width: 400px` card that clips its contents
 * (`overflow: hidden`). Its `.attachment-footer` lays the user-supplied
 * filename (`.attachment-name`), optional size metadata and the download
 * button out in a flex row. The filename is escaped for XSS but is otherwise
 * arbitrary, so a pasted token or a very long unbroken filename is a single
 * min-content word. `.attachment-name` had `flex: 1` with `white-space: nowrap`
 * + `overflow: hidden` + `text-overflow: ellipsis` but no `min-width: 0`, so its
 * automatic minimum size kept that whole word: the row widened past the card
 * and the filename tail and download button were clipped at ~320px.
 *
 * Fix: let the flex child shrink with `min-width: 0` so the single-line
 * ellipsis engages and the whole row stays inside the clipped card. Ordinary
 * short filenames are laid out exactly as before.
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

test('attachment clipping and flex footer layout are preserved', () => {
    const card = blockFor('.attachment');
    assert.match(card, /overflow:\s*hidden\b/, 'card must keep clipping its contents');
    assert.match(card, /max-width:\s*400px\b/, 'desktop card cap must stay');

    const footer = blockFor('.attachment-footer');
    assert.match(footer, /display:\s*flex\b/, 'filename + meta + download flex row must stay');

    const name = blockFor('.attachment-name');
    assert.match(name, /flex:\s*1\b/, 'filename must still flex to fill the row');
    assert.match(name, /white-space:\s*nowrap\b/, 'filename must stay a single line');
    assert.match(name, /overflow:\s*hidden\b/, 'filename must clip');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'filename must ellipsize when it cannot fit');
});

test('attachment name can shrink so a long unbroken filename ellipsizes in view', () => {
    const name = blockFor('.attachment-name');
    assert.match(
        name,
        /min-width:\s*0\b/,
        'the flex filename child must shrink below its min-content width so the ellipsis engages',
    );
});
