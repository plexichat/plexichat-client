/**
 * Narrow-width reflow guard for account detail field values.
 *
 * `.account-card` clips its contents (`overflow: hidden`) and `.detail-row`
 * lays a fixed-width label, the value `<span>` and an action button out in a
 * flex row. The username / email / user id rendered into `.detail-row span`
 * are user-controlled and can be one long unbroken token (a pasted token or
 * a very long email local-part). The span had `flex: 1` with `text-overflow:
 * ellipsis` but no `min-width: 0`, so its automatic minimum size kept the
 * min-content width of that token: the row widened past the card and the
 * value tail (and action button) were clipped at ~320px (WCAG 1.4.10). The
 * `.account-details` flex child has the same shrink problem.
 *
 * Fix: allow both flex children to shrink so the single-line ellipsis engages
 * and long field values stay inside the card. Ordinary short values are laid
 * out exactly as before:
 *   min-width: 0;
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CARDS_CSS = fileURLToPath(new URL('../../src/css/components/cards.css', import.meta.url));
const css = fs.readFileSync(CARDS_CSS, 'utf8');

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

test('account detail clipping and flex rows are preserved', () => {
    const card = blockFor('.account-card');
    assert.match(card, /overflow:\s*hidden\b/, 'card must keep clipping its contents');

    const row = blockFor('.detail-row');
    assert.match(row, /display:\s*flex\b/, 'label + value + action flex row must stay');

    const value = blockFor('.detail-row span');
    assert.match(value, /white-space:\s*nowrap\b/, 'value must stay a single line');
    assert.match(value, /text-overflow:\s*ellipsis\b/, 'value must ellipsize when it cannot fit');
});

test('account detail value can shrink so long field values ellipsize in view', () => {
    const value = blockFor('.detail-row span');
    assert.match(
        value,
        /min-width:\s*0\b/,
        'the flex value child must shrink below its min-content width so the ellipsis engages',
    );

    const details = blockFor('.account-details');
    assert.match(
        details,
        /min-width:\s*0\b/,
        'the ancestor flex child must also shrink so the row cannot widen past the card',
    );
});
