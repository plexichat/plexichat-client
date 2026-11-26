/**
 * WCAG 1.4.1 (Use of Color) regression for the voice "speaking" indicator.
 *
 * `voice/media.js` and `voice/session.js` toggle a `speaking` class on a
 * participant row. In user-panel.css that state was carried only by a green
 * row fill plus a green avatar ring; the participant markup contains no
 * speaking glyph or text. A colour-blind or greyscale user therefore could
 * not tell who was talking. (The volume bar is a separate level meter driven
 * only when a volume frame arrives; the discrete speaking flag itself has no
 * dependable non-colour cue.)
 *
 * The fix appends a small Phosphor "activity" glyph badge to the avatar when
 * speaking, using existing tokens. Colours and the existing ring are left
 * untouched. This test reads the stylesheet as text (scalar/boolean only,
 * no DOM or deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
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
        // Skip a selector that is one item of a comma-grouped prelude.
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
    throw new Error(`${selector} not found in user-panel.css`);
}

test('speaking state keeps its original colour tokens (no restyle)', () => {
    assert.equal(
        ruleFor('.voice-participant.speaking').includes('var(--success)'),
        true,
        'the green fill must stay untouched',
    );
    assert.equal(
        ruleFor('.voice-participant.speaking .voice-participant-avatar').includes('box-shadow: 0 0 0 2px var(--success)'),
        true,
        'the green avatar ring must stay untouched',
    );
});

test('speaking state exposes a glyph cue layer on the avatar', () => {
    const cue = ruleFor('.voice-participant.speaking .voice-participant-avatar::after');
    assert.equal(cue.includes('content: "\\f230";'), true,
        'the speaking cue must render a Phosphor activity glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('position: absolute;'), true,
        'the cue must be an overlay badge, not a flex row');
});

test('speaking cue is anchored to the avatar only while speaking', () => {
    assert.equal(
        ruleFor('.voice-participant.speaking .voice-participant-avatar').includes('position: relative;'),
        true,
        'the speaking avatar must anchor the overlay badge',
    );
    assert.equal(/^\.voice-participant-avatar::after\s*\{/m.test(css), false,
        'a silent participant must not carry the badge');
});
