/**
 * Keyboard focus ring for the suite launcher quick-jump cards.
 *
 * `.plexisuite-jump-card` is a real <button> rendered by home-view.js. Its
 * hover/focus rule declares `outline: none` with a class + pseudo-class
 * specificity of (0,2,0), which is higher than the bare `:focus-visible`
 * (0,1,0) in base/reset.css, and launcher.css is also imported after
 * reset.css. The global keyboard outline was therefore suppressed and the
 * rule only supplied a border/background tint - no focus ring.
 *
 * The fix adds a scoped `:focus-visible` rule that reuses the documented
 * `--focus-ring` token, without restyling the card's resting appearance.
 * This test reads files as text and asserts scalar/boolean facts only; it
 * never builds a DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);

/** Declaration block for a selector prelude, parsed by brace balancing. */
function ruleFor(selector, { last = false } = {}) {
    const needle = `${selector} {`;
    const at = last ? css.lastIndexOf(needle) : css.indexOf(needle);
    assert.notEqual(at, -1, `${selector} not found in launcher.css`);
    const open = at + selector.length + 1;
    assert.equal(css[open], '{', `expected opening brace for ${selector}`);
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

const selector = '.plexisuite-jump-card:focus-visible';

test('quick-jump card is a focusable button, not a decorative div', () => {
    const view = readFileSync(
        new URL('../../src/js/suite/launcher/home-view.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        /createElement\('button'\)[\s\S]{0,200}?className\s*=\s*`plexisuite-jump-card/.test(view),
        true,
    );
});

test('the higher-specificity focus rule still strips the default outline', () => {
    const block = ruleFor(selector); // first occurrence: the combined hover/focus rule
    assert.equal(/outline:\s*none\s*;/.test(block), true);
});

test('a scoped focus-visible rule restores the token-based keyboard focus ring', () => {
    const block = ruleFor(selector, { last: true }); // the appended fix rule
    assert.equal(
        /box-shadow:\s*var\(--focus-ring\)\s*;/.test(block),
        true,
        'keyboard focus must apply the documented --focus-ring token',
    );
});

test('the fix does not restyle the card with a new outline declaration', () => {
    const block = ruleFor(selector, { last: true });
    assert.equal(/outline(?!-offset):/.test(block), false);
});

test('global ring is a bare pseudo-class and the component rule outranks it', () => {
    const reset = readFileSync(
        new URL('../../src/css/base/reset.css', import.meta.url),
        'utf8',
    );
    assert.equal(/:focus-visible\s*\{/.test(reset), true);
    // (0,1,0) global vs (0,2,0) component: class token + pseudo-class.
    assert.equal(/^\.plexisuite-jump-card:focus-visible$/.test(selector), true);
    assert.equal(selector.split(':').length - 1, 1);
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
