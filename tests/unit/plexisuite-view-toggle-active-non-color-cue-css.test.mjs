/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSuite view-mode toggle.
 *
 * src/js/suite/launcher/preferences.js builds each chip with the same label
 * ("Grid" / "List") whether selected or not, and toggles `is-active` together
 * with `aria-pressed` to mark the current mode. The committed
 * `.plexisuite-view-toggle-btn.is-active` rule changed only `background`
 * (--accent) and `color` (#0b0f19); the base rule sets `border: 0` and has no
 * box-shadow, so a greyscale / colour-blind reader could not tell which view
 * mode was active.
 *
 * The fix insets a short bottom edge as a shape cue that survives without
 * colour perception and leaves every original colour token intact. This test
 * reads the stylesheet and source as text only (scalar/boolean assertions;
 * no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/suite/launcher/preferences.js', import.meta.url),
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
    throw new Error(`${selector} not found in launcher.css`);
}

test('is-active is the live pressed marker and labels never change', () => {
    assert.equal(js.includes("button.classList.toggle('is-active', current === mode);"), true,
        'the view toggle must mark the current mode with is-active');
    assert.equal(js.includes("button.setAttribute('aria-pressed', String(current === mode));"), true,
        'the active chip exposes aria-pressed to assistive tech');
    assert.equal(js.includes("button.textContent = mode === 'grid' ? 'Grid' : 'List';"), true,
        'the label is constant per mode, so it cannot signal selection');
});

test('base chip carries no shape cue; active chip differs only in colour', () => {
    const base = ruleFor(css, '.plexisuite-view-toggle-btn');
    const active = ruleFor(css, '.plexisuite-view-toggle-btn.is-active');
    assert.equal(base.includes('border: 0;'), true, 'base chip has no border');
    assert.equal(base.includes('background: transparent;'), true);
    assert.equal(base.includes('color: var(--text-muted);'), true);
    assert.equal(/\b(box-shadow|outline|font-weight)\s*:/.test(base), false,
        'base chip has no shape/typographic cue');
    assert.equal(active.includes('background: var(--accent);'), true);
    assert.equal(active.includes('color: #0b0f19;'), true);
});

test('active chip keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(css, '.plexisuite-view-toggle-btn.is-active');
    assert.equal(active.includes('background: var(--accent);'), true,
        'the active fill must stay untouched');
    assert.equal(active.includes('color: #0b0f19;'), true,
        'the active ink must stay untouched');
});

test('active chip exposes a 2px bottom edge as a non-colour cue', () => {
    const active = ruleFor(css, '.plexisuite-view-toggle-btn.is-active');
    // CSS keywords are case-insensitive; stylelint normalises currentColor to
    // currentcolor in the committed stylesheet. The cue assertion is unchanged.
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i.test(active), true,
        'an inset bottom edge must mark the active mode without relying on hue');
});

test('the non-colour cue is exclusive to the active state', () => {
    const base = ruleFor(css, '.plexisuite-view-toggle-btn');
    assert.equal(base.includes('inset 0 -2px 0'), false,
        'an inactive chip must not carry the bottom-edge cue');
});
