/**
 * Application-name overflow guard for the settings Applications card.
 *
 * `.application-card` is a flex row with no overflow clip and `.application-info`
 * shrinks (`min-width: 0`), but `.application-name` had no line/overflow
 * constraint while its `.application-description` sibling ellipsized. A
 * user-authored name (up to 100 chars, possibly one unbroken token) therefore
 * rendered outside the info column, over the action buttons and past the card
 * edge at narrow widths (WCAG 1.4.10). The fix gives the name the same
 * single-line ellipsis as the description.
 *
 * String/scalar assertions only -- no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/messages.css');
const js = read('../../src/js/settings/applications/index.js');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

const name = blockFor('.application-name');
const desc = blockFor('.application-description');
const info = blockFor('.application-info');
const card = blockFor('.application-card');

test('settings renders a user-authored application name in each list card', () => {
    assert.match(js, /class="application-name"/, 'application-name element must be rendered');
    assert.match(js, /settingsEscapeHtml\(app\.name \|\| 'Unnamed'\)/,
        'the rendered name comes from the user-editable app.name field');
});

test('a long application name gets a single-line ellipsis', () => {
    assert.match(name, /overflow:\s*hidden\s*;/, 'clip the overflowing glyphs');
    assert.match(name, /text-overflow:\s*ellipsis\s*;/, 'show an ellipsis for the clipped tail');
    assert.match(name, /white-space:\s*nowrap\s*;/, 'keep the name to one line like its description');
});

test('the name matches its description sibling and lives in a shrinkable column', () => {
    assert.match(desc, /text-overflow:\s*ellipsis\s*;/, 'description keeps its existing ellipsis');
    assert.match(info, /min-width:\s*0\s*;/, 'the column must be able to shrink for the ellipsis to engage');
    assert.match(card, /display:\s*flex\s*;/, 'the row layout is unchanged');
});

test('the fix is geometry-only and keeps the existing name typography', () => {
    assert.match(name, /font-weight:\s*600\s*;/);
    assert.match(name, /font-size:\s*0\.9375rem\s*;/);
    assert.match(name, /color:\s*var\(--text-primary\)\s*;/);
});
