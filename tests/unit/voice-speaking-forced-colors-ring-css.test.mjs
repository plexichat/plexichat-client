/**
 * Windows High Contrast / `forced-colors: active` voice speaking-ring
 * regression.
 *
 * `voice/media.js` and `voice/session.js` toggle a `speaking` class on a
 * participant row. user-panel.css marks that state with a green avatar ring
 * drawn as `box-shadow: 0 0 0 2px var(--success)`. forced-colors forces
 * `box-shadow` to `none`, so in Windows High Contrast the ring disappears and
 * only the small corner badge is left. The fix redraws the ring as a
 * CanvasText outline inside a forced-colors block, leaving the author ring and
 * every normal theme untouched.
 *
 * Stylesheet text assertions only (scalar/boolean, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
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
        // Skip a selector that is one item of a comma-grouped prelude.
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

/** The `@media (forced-colors: active)` block that contains `selector`. */
function forcedColorsBlockFor(source, selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (from < source.length) {
        const start = source.indexOf(marker, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    const body = source.slice(open + 1, i);
                    if (body.includes(selector)) return { start, body };
                    break;
                }
            }
        }
        from = start + marker.length;
    }
    throw new Error(`no forced-colors block covers ${selector}`);
}

const avatarSpeaking = '.voice-participant.speaking .voice-participant-avatar';

test('speaking ring is a box-shadow with no edge that survives forced-colors', () => {
    const ring = ruleFor(css, avatarSpeaking);
    assert.equal(
        /box-shadow:\s*0\s+0\s+0\s+2px\s+var\(--success\)\s*;/.test(ring),
        true,
        'the speaking ring keeps its author box-shadow',
    );
    assert.equal(
        /\bborder(-(top|right|bottom|left))?\s*:/.test(ring),
        false,
        'a box-shadow ring has no border to fall back to',
    );
    assert.equal(
        /outline\s*:/.test(ring),
        false,
        'the normal-theme rule must not gain an outline',
    );
});

test('forced-colors redraws the speaking ring with an outline', () => {
    const { body } = forcedColorsBlockFor(css, avatarSpeaking);
    const rule = ruleFor(body, avatarSpeaking);
    assert.equal(
        /outline:\s*2px\s+solid\s+CanvasText\s*;/.test(rule),
        true,
        'a CanvasText outline restores the ring in forced-colors',
    );
    assert.equal(
        /outline-offset:\s*0\s*;/.test(rule),
        true,
        'the outline sits where the 2px box-shadow ring was',
    );
    assert.equal(
        body.includes('var(--'),
        false,
        'author colour tokens collapse in forced-colors and must not be relied on',
    );
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const { start } = forcedColorsBlockFor(css, avatarSpeaking);
    const baseIndex = css.indexOf(`${avatarSpeaking} {`);
    assert.equal(
        start > baseIndex,
        true,
        'the forced-colors override must come after the base speaking rule',
    );
    assert.equal(
        /box-shadow:\s*0\s+0\s+0\s+2px\s+var\(--success\)\s*;/.test(ruleFor(css, avatarSpeaking)),
        true,
        'the base rule still uses its original theme token',
    );
});
