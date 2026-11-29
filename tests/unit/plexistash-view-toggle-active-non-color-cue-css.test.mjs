/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiStash view-mode toggle.
 *
 * src/js/suite/apps/plexistash/stash-home.js builds two icon-only buttons
 * ("squares-four" / "list-bullets", labelled Grid view / List view) and marks
 * the current mode with `is-active` plus `aria-pressed`. The committed
 * `.plexistash-view-toggle-btn.is-active` rule changed only `background`
 * (--surface-selected) and `color` (--accent); the base rule sets `border: 0`
 * and has no box-shadow/outline, and plexistash.css has no forced-colors
 * block. Each button keeps its own icon whether selected or not, so the
 * selected mode was invisible without colour perception. The fix insets a
 * short bottom edge as a shape cue and leaves every colour token intact.
 *
 * Stylesheet/source read as text only: scalar/boolean assertions, no DOM
 * deep-diff (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        const open = source.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) return source.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found`);
}

test('is-active is the live pressed marker and each mode keeps its own icon', () => {
    assert.equal(js.includes("button.classList.toggle('is-active', viewMode === mode);"), true,
        'the view toggle must mark the current mode with is-active');
    assert.equal(js.includes("button.setAttribute('aria-pressed', String(viewMode === mode));"), true,
        'the active chip exposes aria-pressed to assistive tech');
    assert.equal(js.includes("mode === 'grid' ? 'squares-four' : 'list-bullets'"), true,
        'the icon is fixed per mode, so it cannot signal selection');
});

test('base chip carries no shape cue', () => {
    const base = ruleFor(css, '.plexistash-view-toggle-btn');
    assert.equal(base.includes('border: 0;'), true, 'base chip has no border');
    assert.equal(base.includes('background: transparent;'), true);
    assert.equal(base.includes('color: var(--text-muted);'), true);
    assert.equal(/\b(box-shadow|outline|font-weight)\s*:/.test(base), false,
        'base chip has no shape/typographic cue');
});

test('active chip keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(css, '.plexistash-view-toggle-btn.is-active');
    assert.equal(active.includes('background: var(--surface-selected);'), true,
        'the active fill must stay untouched');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the a11y-safe active ink token must stay untouched');
    assert.equal(/#(?:[0-9a-f]{3,8})\b|oklch\(/i.test(active), false,
        'the cue must not introduce a magic colour literal');
});

test('active chip exposes a 2px bottom edge as a non-colour cue', () => {
    const active = ruleFor(css, '.plexistash-view-toggle-btn.is-active');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i.test(active), true,
        'an inset bottom edge must mark the active mode without relying on hue');
});

test('the non-colour cue is exclusive to the active state', () => {
    const base = ruleFor(css, '.plexistash-view-toggle-btn');
    assert.equal(base.includes('inset 0 -2px 0'), false,
        'an inactive chip must not carry the bottom-edge cue');
});
