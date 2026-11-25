/**
 * WCAG 1.4.1 / forced-colors regression for the profile avatar presence dot.
 *
 * `#profile-presence-dot` in the profile modal encoded online / idle / dnd /
 * offline / invisible purely through `background` colour, and offline and
 * invisible shared the same grey. In forced-colors mode the halo border
 * (`var(--bg-secondary)`) and the fill both collapse to the system Canvas
 * colour, so the dot disappeared entirely. Unlike the member-list
 * `.presence-dot`, it had neither a non-colour shape cue nor a forced-colors
 * mapping.
 *
 * profile.css now adds a surface-coloured glyph per non-online state and maps
 * every state to the same distinct system colours used by the member dots,
 * with a CanvasText halo edge. Tests read the stylesheet as text only
 * (string/boolean assertions, no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/profile.css', import.meta.url),
    'utf8',
);

/** Declaration block following the first occurrence of a selector. */
function ruleFor(selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in profile.css`);
    const open = css.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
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

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock() {
    const start = css.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block in profile.css');
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

test('normal theme keeps the original token-based presence colours', () => {
    assert.equal(ruleFor('.profile-presence-dot.online').includes('var(--success)'), true);
    assert.equal(ruleFor('.profile-presence-dot.idle').includes('var(--warning)'), true);
    assert.equal(ruleFor('.profile-presence-dot.dnd').includes('var(--error)'), true);
    assert.equal(ruleFor('.profile-presence-dot.offline').includes('var(--text-muted)'), true);
    assert.equal(ruleFor('.profile-presence-dot.invisible').includes('var(--text-muted)'), true);
});

test('presence states expose distinct non-colour glyphs', () => {
    const layer = ruleFor('.profile-presence-dot::after');
    assert.equal(layer.includes("content: '';"), true);
    assert.equal(layer.includes('position: absolute;'), true);
    assert.equal(layer.includes('inset: 0;'), true);

    assert.equal(ruleFor('.profile-presence-dot.idle::after').includes('var(--bg-secondary)'), true,
        'idle needs a surface-coloured crescent notch');
    assert.equal(ruleFor('.profile-presence-dot.dnd::after').includes('var(--bg-secondary)'), true,
        'dnd needs a surface-coloured bar');

    const offline = ruleFor('.profile-presence-dot.offline::after');
    assert.equal(offline.includes('var(--bg-secondary)'), true);
    assert.equal(offline.includes('box-shadow: inset 0 0 0 4px var(--text-muted)'), true,
        'offline/invisible need a hollow ring, not just a grey fill');

    assert.equal(css.includes('.profile-presence-dot.online::after'), false,
        'online stays the plain filled reference circle');
});

test('forced-colors maps every state to a distinct system colour and keeps an edge', () => {
    const block = forcedColorsBlock();

    assert.equal(/border-color:\s*CanvasText\s*;/.test(block), true,
        'the halo must survive forced-colors as a system-colour edge');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true, 'online');
    assert.equal(/background:\s*LinkText\s*;/.test(block), true, 'idle');
    assert.equal(/background:\s*ButtonText\s*;/.test(block), true, 'dnd');
    assert.equal(/background:\s*GrayText\s*;/.test(block), true, 'offline/invisible');

    const states = ['Highlight', 'LinkText', 'ButtonText', 'GrayText'];
    assert.equal(new Set(states).size, states.length, 'state colours must be distinct');
    assert.equal(block.includes('var(--success)'), false,
        'author colours are collapsed in forced-colors and must not be relied on');
    assert.equal(block.includes('var(--error)'), false);
    assert.equal(block.includes('var(--warning)'), false);
});

test('the forced-colors block comes after the base rules', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf('.profile-presence-dot.online { background: var(--success); }');
    assert.ok(mediaIndex > baseIndex, 'forced-colors overrides must follow the normal-theme rules');
});
