/**
 * Keyboard focus ring for the suite launcher "recent item" cards.
 *
 * `.plexisuite-recent-card` is a real <button> (see home-view.js). It shares
 * the combined hover/focus rule with `.plexisuite-app-card`; that rule declares
 * `outline: none` at a class + pseudo-class specificity of (0,2,0), higher than
 * the bare `:focus-visible` (0,1,0) in base/reset.css, and launcher.css is also
 * imported after reset.css. The global keyboard outline was therefore
 * suppressed, and the rule only supplied `--shadow-xs` elevation plus a
 * border/background tint - no focus ring. Unlike the app card (fixed in
 * 89760234), the recent card had no scoped ring of its own, so keyboard users
 * got no visible focus indication on it.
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

/** Declaration block for the first `{ ... }` following `needle`. */
function blockAfter(needle) {
    const at = css.indexOf(needle);
    assert.notEqual(at, -1, `${needle} not found in launcher.css`);
    const open = css.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block after ${needle}`);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block after ${needle}`);
}

// The recent card closes the comma-grouped hover prelude, and its scoped
// focus selector is one item of the grouped focus prelude; both blocks are
// shared with the app card.
const stripNeedle = '.plexisuite-recent-card:hover {';
const stripSelector = '.plexisuite-recent-card:focus-within';
const ringNeedle = '.plexisuite-recent-card:focus-visible,';
const ringSelector = '.plexisuite-recent-card:focus-visible';

test('recent card is a focusable button, not a decorative div', () => {
    const view = readFileSync(
        new URL('../../src/js/suite/launcher/home-view.js', import.meta.url),
        'utf8',
    );
    assert.equal(/createElement\('button'\)/.test(view), true);
    assert.equal(/className = 'plexisuite-recent-card'/.test(view), true);
});

test('global ring is a bare pseudo-class and the component rule outranks it', () => {
    const reset = readFileSync(
        new URL('../../src/css/base/reset.css', import.meta.url),
        'utf8',
    );
    assert.equal(/:focus-visible\s*\{/.test(reset), true);
    // (0,1,0) global vs (0,2,0) component: class token + pseudo-class.
    assert.equal(stripSelector.startsWith('.'), true);
    assert.equal(stripSelector.split(':').length - 1, 1);
});

test('the higher-specificity focus rule still strips the default outline', () => {
    const block = blockAfter(stripNeedle); // combined hover/focus rule
    assert.equal(/outline:\s*none\s*;/.test(block), true);
    // The only "indicator" it supplied was an elevation shadow, not a ring.
    assert.equal(/box-shadow:\s*var\(--shadow-xs\)\s*;/.test(block), true);
    assert.equal(/var\(--focus-ring\)/.test(block), false);
});

test('a scoped focus-visible rule restores the token-based keyboard focus ring', () => {
    const block = blockAfter(ringNeedle); // combined scoped focus rule
    assert.equal(
        /box-shadow:\s*var\(--focus-ring\)\s*;/.test(block),
        true,
        'keyboard focus must apply the documented --focus-ring token',
    );
});

test('the fix does not restyle the card with a new outline declaration', () => {
    const block = blockAfter(ringNeedle);
    // `outline: none` is the pre-existing suppression; no new outline style.
    const outlines = block.match(/\boutline\s*:[^;]*/g) || [];
    assert.equal(outlines.every((decl) => /outline\s*:\s*none\s*$/.test(decl)), true);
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
