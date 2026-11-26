/**
 * Reaction-pill hover-state regression (scalar CSS-text assertions only).
 *
 * `.reaction:hover` declares a hover border colour, but `.reaction.me` has the
 * same specificity and is declared later, so on one of the viewer's own chips
 * that border cue is overridden. `.reaction.me:hover` then only deepened the
 * accent fill from 0.16 to 0.24 alpha, leaving hover visually
 * indistinguishable in greyscale/low-contrast themes. The hover rule now adds a
 * dashed-border shape cue while keeping every existing colour token and the
 * own-reaction check glyph.
 *
 * No happy-dom DOM deep-diff: the stylesheet is read as plain text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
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
    throw new Error(`${selector} not found in messages.css`);
}

test('own-reaction hover keeps its original accent fill', () => {
    assert.match(
        ruleFor('.reaction.me:hover'),
        /background:\s*rgb\(var\(--accent-rgb\), 0\.24\)\s*;/,
        'the existing hover fill tint must stay untouched',
    );
});

test('own-reaction hover has a non-colour border shape cue', () => {
    const body = ruleFor('.reaction.me:hover');
    assert.match(
        body,
        /border-style:\s*dashed\s*;/,
        'hovering an own chip must switch the solid border to dashed, not only change colour',
    );
    assert.equal(
        /#(?:[0-9a-f]{3,8})\b|oklch\(/i.test(body),
        false,
        'the hover cue must not introduce a magic colour literal',
    );
});

test('the generic reaction hover rule is unchanged', () => {
    const base = ruleFor('.reaction:hover');
    assert.match(base, /background:\s*var\(--bg-hover\)\s*;/);
    assert.match(base, /border-color:\s*var\(--border-strong\)\s*;/);
});

test('the own-reaction check glyph remains scoped to own chips', () => {
    assert.match(ruleFor('.reaction.me::after'), /content:\s*"\\f33e"\s*;/);
    assert.equal(css.includes('.reaction::after'), false,
        'a reaction the viewer did not pick must not carry the check');
});
