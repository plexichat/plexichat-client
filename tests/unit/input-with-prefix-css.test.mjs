/**
 * Create-channel name field: the decorative type glyph stays inside the field.
 *
 * app.html emits a `.input-with-prefix` wrapper with a `.input-prefix` glyph,
 * and listeners-composer.js swaps that glyph between hash/speaker per channel
 * type. Neither class had any CSS rule in the committed tree, so the glyph
 * rendered as a bare inline element on its own line ABOVE the name input. The
 * fix anchors it at the field's leading edge with token-backed ink and reserves
 * padding so typed names never overlap it.
 *
 * Scalar CSS-contract checks only: read stylesheet/markup/handler as text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const INPUTS_CSS = fs.readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8');
const APP_HTML = fs.readFileSync(
    new URL('../../src/app.html', import.meta.url), 'utf8');
const LISTENERS_JS = fs.readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8');

/** Body of the balanced `{ ... }` block that opens at `from`. */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.ok(open !== -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

function ruleBody(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.ok(at !== -1, `expected an exact \`${selector} { ... }\` rule`);
    return blockBody(source, at);
}

test('the create-channel dialog emits the prefixed name field', () => {
    assert.match(
        APP_HTML,
        /<div class="input-with-prefix">\s*<span class="input-prefix">#<\/span>/,
        'the dialog must emit the wrapper and the glyph span',
    );
    assert.match(
        APP_HTML,
        /id="channel-name"[\s\S]{0,120}class="form-input"/,
        'the name control must carry .form-input so the padding rule applies',
    );
});

test('the sync handler swaps the glyph by channel type', () => {
    assert.match(
        LISTENERS_JS,
        /querySelector\(\s*["']#create-channel-form \.input-prefix["']\s*,?\s*\)/,
    );
    assert.match(LISTENERS_JS, /namePrefix\.innerHTML\s*=\s*isTextual\s*\?/);
});

test('the wrapper is a relative flex row and the glyph is overlaid', () => {
    const wrap = ruleBody(INPUTS_CSS, '.input-with-prefix');
    assert.match(wrap, /position:\s*relative\s*;/);
    assert.match(wrap, /display:\s*flex\s*;/);
    assert.match(wrap, /align-items:\s*center\s*;/);

    const glyph = ruleBody(INPUTS_CSS, '.input-prefix');
    assert.match(glyph, /position:\s*absolute\s*;/);
    assert.match(glyph, /(?:left|inset-inline-start):\s*\d+px\s*;/);
    assert.match(glyph, /pointer-events:\s*none\s*;/);
    assert.match(glyph, /color:\s*var\(--text-muted\)\s*;/);
    assert.doesNotMatch(
        glyph,
        /#[0-9a-fA-F]{3,8}\b/,
        'the glyph ink must come from a design token, not a raw colour',
    );
});

test('the input reserves leading room for the glyph', () => {
    const input = ruleBody(INPUTS_CSS, '.input-with-prefix .form-input');
    assert.match(input, /padding-(?:left|inline-start):\s*\d+px\s*;/);
});
