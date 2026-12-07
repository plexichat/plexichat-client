/**
 * WCAG 1.4.1 (Use of Color) regression for the Friends-modal tab widget.
 *
 * initFriendModalTabs() in src/js/friends/index.js toggles `.active` on the
 * selected tab and mirrors it to `aria-selected` (assistive tech only). The
 * base `.friend-tab` rule sets `border: none` and `font-weight: 500`, and the
 * `.active` rule changed only `background` and `color`: a greyscale or
 * colour-blind sighted reader could not tell which tab was open. The sibling
 * Invite-modal tabs carry a `border-bottom: 2px solid var(--accent)` cue, but
 * the Friends tabs had none (only a forced-colors media redraw existed).
 *
 * The fix bolds the selected label (`font-weight: 700`) -- a non-colour,
 * typographic cue already used by the PlexiScribe ribbon tabs. All original
 * colour tokens are untouched. Scalar string/attribute assertions only -- no
 * DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/friends.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/friends/index.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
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
    throw new Error(`${selector} not found in friends.css`);
}

test('the committed active tab had no non-colour cue (non-vacuity)', () => {
    // The base tab has no border/shadow to survive; only colour changed.
    const base = ruleFor('.friend-tab');
    assert.equal(/border:\s*none\s*;/.test(base), true,
        'base tab has no border');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'base tab has no box-shadow/outline');
    assert.equal(base.includes('font-weight: 500;'), true,
        'idle label weight is 500');
});

test('active Friends tab keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor('.friend-tab.active');
    assert.equal(active.includes('background: var(--bg-secondary);'), true,
        'the active background token must stay untouched');
    assert.equal(active.includes('color: var(--text-primary);'), true,
        'the active ink token must stay untouched');
});

test('active tab bolds its label as a non-colour cue', () => {
    const active = ruleFor('.friend-tab.active');
    assert.equal(active.includes('font-weight: 700;'), true,
        'a bold label marks the active tab without relying on hue');
});

test('the bold cue is exclusive to the active state', () => {
    assert.equal(ruleFor('.friend-tab:hover').includes('font-weight'), false,
        'hover must not reuse the selection cue');
    assert.equal(ruleFor('.friend-tab').includes('font-weight: 700'), false,
        'idle tabs must not be bold');
});

test('JS still toggles the active class and mirrors aria-selected', () => {
    assert.match(js, /classList\.toggle\('active', active\)/);
    assert.match(js, /setAttribute\('aria-selected', active \? 'true' : 'false'\)/);
});
