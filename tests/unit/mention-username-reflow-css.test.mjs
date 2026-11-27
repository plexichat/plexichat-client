/**
 * WCAG 1.4.10 reflow guard for @mention suggestion usernames.
 *
 * mentions.js renders each server-supplied `user.username` into a
 * `.mention-username` span inside a `.mention-item` flex row in the
 * `.mention-autocomplete` dropdown. Handles are normally single unbreakable
 * tokens; with the default `min-width: auto` the span kept its min-content
 * width, widened the row past the viewport-clamped, paint-clipped dropdown
 * and left the tail unreachable at the 320px CSS width produced by 400%
 * zoom. Give the name the same shrink guard and single-line ellipsis the
 * other suggestion/list labels use.
 *
 * Reads source directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/mentions.css', import.meta.url)),
    'utf8',
);
const js = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/mentions.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector, source = css) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`);
    const m = re.exec(plain);
    assert.ok(m, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', m.index);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('mention autocomplete renders a server-controlled username in a flex row', () => {
    assert.match(js, /<span class="mention-username">\$\{escHtml\(user\.username\)\}<\/span>/,
        'the suggestion name is the server-supplied username');
    assert.match(js, /class="mention-item/, 'the name sits in a mention-item row');
    assert.match(blockFor('.mention-item'), /display:\s*flex\b/, '.mention-item is a flex row');
    assert.match(blockFor('.mention-avatar'), /flex-shrink:\s*0\b/, 'the leading avatar cannot shrink');
    assert.match(blockFor('.mention-autocomplete'), /contain:\s*layout paint\b/,
        'the dropdown clips its painted overflow');
    assert.match(blockFor('.mention-autocomplete'), /max-width:\s*calc\(100vw - 16px\)/,
        'the dropdown is capped to the viewport width');
});

test('a long unbreakable username ellipsizes instead of overflowing the clipped dropdown', () => {
    const name = blockFor('.mention-username');
    assert.match(name, /min-width:\s*0\b/, 'allow the name to shrink below its min-content width');
    assert.match(name, /white-space:\s*nowrap\b/, 'keep the handle on one line');
    assert.match(name, /overflow:\s*hidden\b/, 'clip the overflowing glyphs');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'show an ellipsis for the clipped tail');
});

test('the fix is geometry-only: mention name typography and colour are unchanged', () => {
    const name = blockFor('.mention-username');
    assert.match(name, /font-size:\s*var\(--text-sm\)/, 'base font size token retained');
    assert.match(name, /font-weight:\s*500\b/, 'base weight retained');
    assert.doesNotMatch(name, /\bcolor\s*:/, 'no colour declaration added');
    assert.doesNotMatch(name, /\bbackground\s*:/, 'no surface declaration added');
});
