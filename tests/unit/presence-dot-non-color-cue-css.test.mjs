/**
 * WCAG 1.4.1 (Use of Color) regression for avatar presence dots.
 *
 * `.presence-dot` used to encode online / idle / dnd / offline / invisible
 * purely through its `background` colour (green/yellow/red/grey) on otherwise
 * identical 12px circles. In avatars, the dot is the only presence cue - there
 * is no adjacent status text - so the state disappears in greyscale or for a
 * colour-blind user. Add a surface-coloured glyph over the fill for each
 * non-online state so the distinction survives without colour.
 *
 * The colour tokens are left intact; this only asserts the extra shape cue.
 * Tests inspect the stylesheet text only (string/boolean, no DOM/deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const avatarCss = readFileSync(
    new URL('../../src/css/components/avatars.css', import.meta.url),
    'utf8',
);

/** Declaration block following a selector (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const at = avatarCss.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in avatars.css`);
    const open = avatarCss.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    let depth = 0;
    for (let i = open; i < avatarCss.length; i += 1) {
        if (avatarCss[i] === '{') depth += 1;
        else if (avatarCss[i] === '}') {
            depth -= 1;
            if (depth === 0) return avatarCss.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('presence states keep their original colour tokens (no restyle)', () => {
    assert.equal(ruleFor('.presence-dot.online').includes('var(--success)'), true);
    assert.equal(ruleFor('.presence-dot.idle').includes('var(--warning)'), true);
    assert.equal(ruleFor('.presence-dot.dnd').includes('var(--error)'), true);
    assert.equal(ruleFor('.presence-dot.offline').includes('var(--text-muted)'), true);
    assert.equal(ruleFor('.presence-dot.invisible').includes('var(--text-muted)'), true);
});

test('presence dot exposes a glyph layer for non-colour cues', () => {
    const body = ruleFor('.presence-dot::after');
    assert.equal(body.includes("content: '';"), true);
    assert.equal(body.includes('position: absolute;'), true);
    assert.equal(body.includes('inset: 0;'), true);
});

test('idle / dnd / offline states add distinct shape cues', () => {
    assert.equal(ruleFor('.presence-dot.idle::after').includes('var(--bg-secondary)'), true,
        'idle needs a surface-coloured crescent notch');
    assert.equal(ruleFor('.presence-dot.dnd::after').includes('var(--bg-secondary)'), true,
        'dnd needs a surface-coloured bar');

    const offline = ruleFor('.presence-dot.offline::after');
    assert.equal(offline.includes('var(--bg-secondary)'), true);
    assert.equal(offline.includes('box-shadow: inset 0 0 0 2px var(--text-muted)'), true,
        'offline needs a hollow ring, not just a grey fill');
});

test('online stays a plain filled circle (the reference shape)', () => {
    assert.equal(avatarCss.includes('.presence-dot.online::after'), false,
        'online is the baseline shape and must not carry a cut-out');
});
