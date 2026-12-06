/**
 * Keyboard focus ring for the PlexiScript inline file-rename field.
 *
 * `.plexiscript-file-tab-input` is created and auto-focused by the inline
 * rename flow (project-files.js -> beginInlineRename calls input.focus()) and
 * is keyboard-driven (Enter/Escape commit/cancel). Its base rule declares
 * `outline: none` and plexiscript.css is imported after base/reset.css, so at
 * equal specificity it overrides the global `:focus-visible` outline and there
 * was no `box-shadow` focus indicator anywhere for the field. Keyboard users
 * therefore got no visible focus indication.
 *
 * The fix reuses the documented `--focus-ring` token via a scoped
 * `:focus-visible` rule (the same pattern as the Quick Open input in this
 * file). This test reads the stylesheet as text and asserts the rule/property
 * exists as strings - it never builds a DOM.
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

test('base inline rename input still strips the default outline', () => {
    const block = ruleFor(source, '.plexiscript-file-tab-input');
    assert.match(block, /outline:\s*none\s*;/);
});

test('inline rename input restores a token-based keyboard focus ring', () => {
    const block = ruleFor(source, '.plexiscript-file-tab-input:focus-visible');
    assert.match(
        block,
        /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus must apply the documented --focus-ring token so the ' +
        'auto-focused rename field has a visible focus indicator',
    );
});

test(' plexiscript stylesheet is imported after the global reset', () => {
    const entry = readFileSync(
        new URL('../../src/css/entry-main.css', import.meta.url),
        'utf8',
    );
    const resetAt = entry.indexOf('./base/reset.css');
    const plexiAt = entry.indexOf('./features/plexiscript.css');
    assert.notEqual(resetAt, -1, 'reset.css import not found');
    assert.notEqual(plexiAt, -1, 'plexiscript.css import not found');
    assert.ok(
        plexiAt > resetAt,
        'plexiscript.css must load after reset.css for the equal-specificity override',
    );
});
