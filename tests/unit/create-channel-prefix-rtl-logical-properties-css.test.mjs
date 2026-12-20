/**
 * Create-channel prefix RTL guard.
 *
 * `.input-prefix` is the channel-type glyph (# / speaker) that leads the
 * channel-name field, and `.input-with-prefix .form-input` reserves the gutter
 * it sits in. Both edges were physical (`left: 12px`, `padding-left: 36px`),
 * which only matches the writing direction while it is LTR: under `dir=rtl`
 * the name starts at the right edge while the glyph stays pinned to the
 * physical left, detached from the text it prefixes.
 *
 * Logical properties (`inset-inline-start`, `padding-inline-start`) resolve to
 * the identical declarations in LTR and follow the writing direction when it
 * flips, so this is a no-op for the current LTR-only UI and correct once a
 * direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet/markup as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const APP_HTML = readFileSync(
    new URL('../../src/app.html', import.meta.url),
    'utf8',
);
const COMPOSER_JS = readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude at the start of a rule. */
function blockFor(css, selector) {
    const marker = `\n${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('prefix glyph anchors to the inline-start edge', () => {
    const block = blockFor(source, '.input-prefix');
    assert.match(block, /inset-inline-start:\s*12px\s*;/);
    assert.doesNotMatch(
        block,
        /(?:^|[;\s])left\s*:/,
        'no physical left anchor may remain on the direction-bearing edge',
    );
});

test('name field reserves the prefix gutter on the inline-start side', () => {
    const block = blockFor(source, '.input-with-prefix .form-input');
    assert.match(block, /padding-inline-start:\s*36px\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])padding-left\s*:/);
});

test('the absolute anchor still resolves against the field wrapper', () => {
    const wrapper = blockFor(source, '.input-with-prefix');
    assert.match(wrapper, /position:\s*relative\s*;/);
});

test('non-vacuity: the prefix is real, live markup', () => {
    assert.match(APP_HTML, /class="input-with-prefix"/);
    assert.match(APP_HTML, /class="input-prefix"/);
    // The glyph is swapped for the selected channel type, so the element is
    // driven at runtime rather than a static decoration.
    assert.match(COMPOSER_JS, /#create-channel-form \.input-prefix/);
});
