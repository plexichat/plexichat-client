/**
 * WCAG 1.4.10 reflow guard for user-authored webhook names in server settings.
 *
 * `.webhook-item` is a space-between flex row (avatar / main / actions).
 * `renderWebhooks()` interpolates `w.name` -- the 80-character user-editable
 * field -- into `.webhook-item-name` inside the shrinkable `.webhook-item-main`
 * column. That column has `min-width: 0`, but the name had no line/clip rule,
 * so a pasted token long enough to be a single min-content word painted out of
 * its box and over the Copy URL / Regenerate Token / Edit / Delete buttons at
 * narrow widths. Give the name the same single-line ellipsis every other list
 * label uses. Geometry only -- colours, type and spacing are untouched.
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

test('server settings renders the user-authored webhook name into .webhook-item-name', () => {
    assert.match(
        js,
        /class="webhook-item-name">\$\{escapeHtml\(w\.name \|\| 'Webhook'\)\}/,
        'the name element carries the server-supplied w.name',
    );
});

test('webhook row keeps its space-between flex layout and shrinkable main column', () => {
    assert.match(blockFor('.webhook-item'), /display:\s*flex\b/);
    assert.match(blockFor('.webhook-item'), /justify-content:\s*space-between\b/);
    assert.match(blockFor('.webhook-item-main'), /flex:\s*1\b/);
    assert.match(blockFor('.webhook-item-main'), /min-width:\s*0\b/);
});

test('a long webhook name ellipsizes inside its column instead of covering the action buttons', () => {
    const name = blockFor('.webhook-item-name');
    assert.match(name, /min-width:\s*0\b/, 'the name must be allowed to shrink below its min-content width');
    assert.match(name, /white-space:\s*nowrap\b/, 'keep the name on one line');
    assert.match(name, /overflow:\s*hidden\b/, 'clip the overflowing glyphs');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'show an ellipsis for the clipped tail');
});

test('the fix is geometry-only: name typography is unchanged', () => {
    const name = blockFor('.webhook-item-name');
    assert.match(name, /font-weight:\s*600\b/);
    assert.match(name, /color:\s*var\(--text-primary\)\s*;/);
});
