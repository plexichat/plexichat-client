/**
 * Keyboard focus ring for the PlexiSuite launcher search input.
 *
 * `#plexisuite-search` is a real <input type="search"> (with an aria-label) in
 * both the app and suite shells. Its base rule `.plexisuite-search input`
 * declares `outline: 0` at a specificity of (0,1,1) - one class + one type
 * selector - which is higher than the bare global `:focus-visible` (0,1,0) in
 * base/reset.css, and launcher.css is imported after reset.css. The global
 * keyboard outline was therefore suppressed on the input itself; the only
 * nearby indicator was a soft `--accent-soft` tint on the wrapper's
 * `:focus-within`, not the documented `--focus-ring` token on the focused
 * control.
 *
 * The fix adds a scoped `.plexisuite-search input:focus-visible` rule that
 * reuses the documented `--focus-ring` token, without restyling the input's
 * resting appearance. This test reads files as text and asserts scalar /
 * boolean facts only; it never builds a DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const needle = `${selector} {`;
    const at = css.indexOf(needle);
    assert.notEqual(at, -1, `${selector} not found in launcher.css`);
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

const baseSelector = '.plexisuite-search input';
const ringSelector = '.plexisuite-search input:focus-visible';

test('launcher search is a real, labelled, focusable search input', () => {
    const app = readFileSync(
        new URL('../../src/app.html', import.meta.url),
        'utf8',
    );
    assert.equal(
        /<input[^>]*id="plexisuite-search"[^>]*type="search"[^>]*aria-label="[^"]+"/.test(app),
        true,
    );
});

test('global ring is a bare pseudo-class that the component rule outranks', () => {
    const reset = readFileSync(
        new URL('../../src/css/base/reset.css', import.meta.url),
        'utf8',
    );
    assert.equal(/:focus-visible\s*\{/.test(reset), true);
    // (0,1,0) global vs (0,1,1) component: class token + type selector.
    assert.equal(baseSelector.split(' ').length, 2);
    assert.equal(baseSelector.startsWith('.'), true);
});

test('the higher-specificity base rule still strips the input outline', () => {
    const block = ruleFor(baseSelector);
    assert.equal(/outline:\s*0\s*;/.test(block), true);
    assert.equal(/var\(--focus-ring\)/.test(block), false);
});

test('a scoped focus-visible rule restores the token-based keyboard ring', () => {
    const block = ruleFor(ringSelector);
    assert.equal(
        /box-shadow:\s*var\(--focus-ring\)\s*;/.test(block),
        true,
        'keyboard focus must apply the documented --focus-ring token on the input',
    );
});

test('the fix does not restyle the input with a new outline declaration', () => {
    const block = ruleFor(ringSelector);
    assert.equal(/outline(?!-offset):/.test(block), false);
});

test('launcher stylesheet is imported after the global reset', () => {
    const entry = readFileSync(
        new URL('../../src/css/entry-main.css', import.meta.url),
        'utf8',
    );
    const resetAt = entry.indexOf('./base/reset.css');
    const launcherAt = entry.indexOf('./suite/launcher.css');
    assert.equal(resetAt >= 0, true, 'reset.css import not found');
    assert.equal(launcherAt >= 0, true, 'launcher.css import not found');
    assert.equal(
        launcherAt > resetAt,
        true,
        'launcher.css must load after reset.css for the override',
    );
});
