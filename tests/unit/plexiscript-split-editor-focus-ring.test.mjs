/**
 * Keyboard focus ring for the PlexiScript split-view secondary editor.
 *
 * `.plexiscript-split-editor` is a Tab-focusable <textarea> created by
 * split-view.js with an aria-label. Its base rule declares `outline: none`
 * and plexiscript.css is imported after base/reset.css, so at equal
 * specificity (0,1,0) it overrides the global `:focus-visible` outline and
 * there was no other focus indicator for the field. Keyboard users therefore
 * got no visible focus indication.
 *
 * The fix reuses the documented `--focus-ring` token via a scoped
 * `:focus-visible` rule (the same pattern as the inline rename field in this
 * file). This test reads the stylesheet as text and asserts scalar/boolean
 * facts about the rules - it never builds a DOM.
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

test('split-view editor base rule still strips the default outline', () => {
    const block = ruleFor(source, '.plexiscript-split-editor');
    assert.equal(/outline:\s*none\s*;/.test(block), true);
});

test('split-view editor restores a token-based keyboard focus ring', () => {
    const block = ruleFor(source, '.plexiscript-split-editor:focus-visible');
    assert.equal(
        /box-shadow:\s*var\(--focus-ring\)\s*;/.test(block),
        true,
        'keyboard focus must apply the documented --focus-ring token',
    );
});

test('the fix does not restyle the editor with a new outline declaration', () => {
    const block = ruleFor(source, '.plexiscript-split-editor:focus-visible');
    assert.equal(/outline(?!-offset):/.test(block), false);
});

test('plexiscript stylesheet is imported after the global reset', () => {
    const entry = readFileSync(
        new URL('../../src/css/entry-main.css', import.meta.url),
        'utf8',
    );
    const resetAt = entry.indexOf('./base/reset.css');
    const plexiAt = entry.indexOf('./features/plexiscript.css');
    assert.equal(resetAt >= 0, true, 'reset.css import not found');
    assert.equal(plexiAt >= 0, true, 'plexiscript.css import not found');
    assert.equal(
        plexiAt > resetAt,
        true,
        'plexiscript.css must load after reset.css for the equal-specificity override',
    );
});
