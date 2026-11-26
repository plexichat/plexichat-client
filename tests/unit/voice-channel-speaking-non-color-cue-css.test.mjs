/**
 * WCAG 1.4.1 (Use of Color) regression for the sidebar voice-channel
 * "speaking" indicator.
 *
 * In sidebar.css the speaking state on a voice-channel participant was carried
 * only by green name text plus a green avatar ring; the participant markup has
 * no speaking glyph or text. A colour-blind or greyscale user could not tell
 * who was talking in the hover participants list. The fix appends a small
 * Phosphor "activity" glyph badge to the avatar while speaking, using existing
 * tokens. Colours and the existing ring are left untouched. Scalar/boolean CSS
 * text assertions only; no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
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
    throw new Error(`${selector} not found in sidebar.css`);
}

test('speaking state keeps its original colour tokens (no restyle)', () => {
    assert.equal(
        ruleFor('.voice-channel-participant.speaking').includes('var(--success)'),
        true,
        'the green name text must stay untouched',
    );
    assert.equal(
        ruleFor('.voice-channel-participant.speaking .voice-channel-participant-avatar').includes('box-shadow: 0 0 0 2px var(--success)'),
        true,
        'the green avatar ring must stay untouched',
    );
});

test('speaking state exposes a glyph cue layer on the avatar', () => {
    const cue = ruleFor('.voice-channel-participant.speaking .voice-channel-participant-avatar::after');
    assert.equal(cue.includes('content: "\\f230";'), true,
        'the speaking cue must render a Phosphor activity glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('position: absolute;'), true,
        'the cue must be an overlay badge, not a flex row');
});

test('speaking cue is anchored to the avatar only while speaking', () => {
    assert.equal(
        ruleFor('.voice-channel-participant.speaking .voice-channel-participant-avatar').includes('position: relative;'),
        true,
        'the speaking avatar must anchor the overlay badge',
    );
    assert.equal(/^\.voice-channel-participant-avatar::after\s*\{/m.test(css), false,
        'a silent participant must not carry the badge');
});
