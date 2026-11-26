/**
 * Keyboard focus ring for the PlexiScript Quick Open search field.
 *
 * `.plexiscript-quick-open-input` is auto-focused when the Quick Open palette
 * opens (quick-open.js / quick-open-palette.js call `input.focus()`), and it
 * is a text input, so it matches `:focus-visible`. Its base rule declares
 * `outline: none` and this stylesheet is imported after `base/reset.css`, so
 * at equal specificity it overrides the global `:focus-visible` outline and
 * there is no `box-shadow` focus indicator anywhere for the field. Keyboard
 * users therefore get no visible focus indication.
 *
 * The fix reuses the documented `--focus-ring` token via a scoped
 * `:focus-visible` rule (the same pattern as buttons.css / context-menu.css).
 * This test reads the stylesheet as text and asserts the rule/property exists
 * as strings - it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in plexiscript.css`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('base Quick Open input still strips the default outline', () => {
    const block = ruleFor(source, '.plexiscript-quick-open-input');
    assert.match(block, /outline:\s*none\s*;/);
});

test('Quick Open input restores a token-based keyboard focus ring', () => {
    const block = ruleFor(source, '.plexiscript-quick-open-input:focus-visible');
    assert.match(
        block,
        /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus must apply the documented --focus-ring token so the ' +
        'auto-focused search field has a visible focus indicator',
    );
});
