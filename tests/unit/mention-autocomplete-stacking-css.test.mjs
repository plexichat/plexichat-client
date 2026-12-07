/**
 * The @mention dropdown must stack above sticky header chrome.
 *
 * mentions.js appends `.mention-autocomplete` to <body> as a fixed listbox, so
 * it competes in the root stacking context with sticky surfaces such as the
 * mobile `.content-header`, `.plexisuite-header` and the theme topbar — all at
 * --z-sticky (200). With --z-dropdown (100) those headers paint over the top
 * option rows and the covered options cannot be clicked. The dropdown uses the
 * shared --z-nav (400) step: above sticky chrome, below --z-overlay / --z-modal,
 * so modal layering is preserved.
 *
 * Plain-text CSS/JS assertions only — no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/mentions.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const js = fs.readFileSync(
    new URL('../../src/js/mentions.js', import.meta.url), 'utf8',
);
const vars = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

function zToken(name) {
    const match = vars.match(new RegExp(`--${name}:\\s*(\\d+)\\s*;`));
    assert.ok(match, `missing --${name} in the shared z-index scale`);
    return Number(match[1]);
}

test('the mention dropdown is a body-level fixed listbox', () => {
    const block = blockFor('.mention-autocomplete');
    assert.match(block, /position:\s*fixed\s*;/);
    assert.match(js, /document\.body\.appendChild\(dropdown\)/);
});

test('the mention dropdown clears sticky chrome but stays below overlays', () => {
    const block = blockFor('.mention-autocomplete');
    assert.match(block, /z-index:\s*var\(--z-nav\)\s*;/);
    assert.doesNotMatch(block, /z-index:\s*var\(--z-dropdown\)\s*;/);
    assert.ok(zToken('z-nav') > zToken('z-sticky'), '--z-nav must clear --z-sticky');
    assert.ok(zToken('z-nav') < zToken('z-overlay'), '--z-nav must stay below --z-overlay');
    assert.ok(zToken('z-nav') < zToken('z-modal'), '--z-nav must stay below --z-modal');
});
