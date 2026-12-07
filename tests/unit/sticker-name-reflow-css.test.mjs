/**
 * WCAG 1.4.10 reflow guard for sticker names in server settings.
 *
 * loadServerStickersForSettings() (server-extras.js) paints the
 * server-supplied `sticker.name` into `.emoji-name` inside an `.emoji-item`
 * flex row in `#server-sticker-list`. The settings list reuses the emoji
 * item/name classes but is NOT a descendant of `#server-emoji-list`, so none
 * of the `#server-emoji-list`-scoped reflow rules reach it. The bare
 * `.emoji-name` child had no line/clip rule, so a name arriving as one
 * unbreakable token kept its min-content width as a flex item, widened the
 * row and painted over the sibling Delete button at the 320px CSS width
 * produced by 400% zoom. Give it the same shrink guard and single-line
 * ellipsis its emoji-list sibling uses. Geometry only -- colours, type and
 * spacing are untouched.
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
const pickerCss = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/emoji-picker.css', import.meta.url)),
    'utf8',
);
const js = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url)),
    'utf8',
);
const ui = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url)),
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

test('sticker settings renders server-controlled sticker.name in an .emoji-item row outside the emoji-scoped rules', () => {
    assert.match(ui, /id="server-sticker-list"/, 'the sticker settings list is rooted at #server-sticker-list');
    assert.match(js, /item\.className = 'emoji-item'/, 'the sticker row reuses .emoji-item');
    assert.match(js, /name\.className = 'emoji-name'/, 'the sticker name reuses .emoji-name');
    assert.match(js, /name\.textContent = sticker\.name/, 'the sticker name is server-controlled');
    assert.match(blockFor('.emoji-item', pickerCss), /display:\s*flex\b/, '.emoji-item is a flex row');
    assert.match(css, /#server-emoji-list \.emoji-name\s*\{/, 'the emoji-list reflow rule is scoped to #server-emoji-list only');
});

test('sticker row keeps its flex layout and sibling Delete control', () => {
    assert.match(blockFor('.emoji-item', pickerCss), /display:\s*flex\b/);
    assert.match(blockFor('#server-sticker-list .emoji-item'), /min-width:\s*0\b/, 'the sticker row can shrink in the grid');
    assert.match(js, /deleteBtn\.className = 'delete-emoji-btn'/, 'the sibling Delete button is present');
});

test('a long unbreakable sticker name ellipsizes instead of covering the Delete control', () => {
    const name = blockFor('#server-sticker-list .emoji-name');
    assert.match(name, /min-width:\s*0\b/, 'allow the name to shrink below its min-content width');
    assert.match(name, /white-space:\s*nowrap\b/, 'keep the sticker name on one line');
    assert.match(name, /overflow:\s*hidden\b/, 'clip the overflowing glyphs');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'show an ellipsis for the clipped tail');
});

test('the fix is geometry-only: sticker name typography and colour are unchanged', () => {
    const name = blockFor('#server-sticker-list .emoji-name');
    assert.doesNotMatch(name, /\bcolor\s*:/, 'no colour declaration added');
    assert.doesNotMatch(name, /\bfont-size\s*:/, 'no type declaration added');
    assert.doesNotMatch(name, /\bbackground\s*:/, 'no surface declaration added');
});
