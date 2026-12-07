/**
 * WCAG 1.4.1 (Use of Color) regression for the emoji/sticker picker tabs.
 *
 * `.emoji-tab.active` (role="tab", aria-selected) marked the selected
 * category/pack in the normal theme only with a --bg-elevated fill, accent
 * ink and a --shadow-xs depth shadow - colour cues only, so a greyscale or
 * colour-blind reader could not pick the active icon-only tab out of the
 * strip (aria-selected helps assistive tech only, and the existing
 * forced-colors redraw applies only in High Contrast). The base rule now
 * also carries an inset bottom bar (the .voice-btn.active precedent): a
 * shape cue that survives greyscale, is scoped to the active tab, and is
 * layout-neutral. Every original colour token stays untouched.
 *
 * Stylesheet read as text only - scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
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

test('active tab keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(css, '.emoji-tab.active');
    assert.equal(/background:\s*var\(--bg-elevated\)\s*;/.test(active), true,
        'the active fill token must stay untouched');
    assert.equal(/color:\s*var\(--accent\)\s*;/.test(active), true,
        'the active ink token must stay untouched');
    assert.equal(active.includes('var(--shadow-xs)'), true,
        'the original depth shadow must stay untouched');
});

test('active tab gains an inset bottom bar as a non-colour cue', () => {
    const active = ruleFor(css, '.emoji-tab.active');
    assert.equal(active.includes('inset 0 -2px 0 currentcolor'), true,
        'a 2px inset bottom bar marks the selected tab by shape, not hue');
    assert.equal(/border(-[a-z]+)?\s*:/.test(active), false,
        'the cue is an inset shadow, so no border changes tab geometry');
    assert.equal(/outline\s*:/.test(active), false,
        'no outline is introduced on the selected tab');
    assert.equal(/(^|[^-])(width|height|padding)\s*:/.test(active), false,
        'the selected-tab rule must not change the 32px tab geometry');
});

test('the bottom-bar cue is scoped to the active tab only', () => {
    assert.equal(ruleFor(css, '.emoji-tab').includes('inset 0 -2px 0'), false,
        'an inactive tab must not carry the selection bar');
    assert.equal(ruleFor(css, '.emoji-tab:hover').includes('inset 0 -2px 0'), false,
        'hover alone must not paint the selection bar');
});

test('the forced-colors selected-tab cue is preserved', () => {
    assert.equal(/border-bottom:\s*2px solid CanvasText\s*;/.test(css), true,
        'High Contrast still redraws the active tab with a CanvasText edge');
});
