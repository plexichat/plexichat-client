/**
 * WCAG 1.4.1 (Use of Color) regression for the viewer's own reaction.
 *
 * The reaction chip is rendered in message-renderer.js as a <button> with an
 * optional `.me` class. `aria-pressed` and the aria-label name the state for
 * assistive tech, but visually the "this is your reaction" state was carried
 * only by colour: an accent-tinted fill, an accent border and accent ink on
 * the count. The emoji + count are identical whether or not the viewer reacted,
 * so a colour-blind or greyscale reader could not tell their own reactions
 * apart from everyone else's.
 *
 * The fix adds a small Phosphor check glyph via ::after on `.reaction.me`, using
 * existing tokens. All original colours are left untouched; this test reads
 * the stylesheet as text only (scalar/boolean, no DOM or deep diffs).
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
    throw new Error(`${selector} not found in messages.css`);
}

test('own reaction keeps its original colour tokens (no restyle)', () => {
    const me = ruleFor('.reaction.me');
    assert.equal(me.includes('background: rgb(var(--accent-rgb), 0.16)'), true,
        'the accent tint fill must stay untouched');
    assert.equal(me.includes('border-color: var(--accent)'), true,
        'the accent border must stay untouched');
    assert.equal(me.includes('color: var(--text-primary)'), true);
    assert.equal(ruleFor('.reaction.me .reaction-count').includes('color: var(--accent-ink)'), true,
        'the accent count ink must stay untouched');
});

test('own reaction exposes a check glyph as a non-colour cue', () => {
    const cue = ruleFor('.reaction.me::after');
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('color: var(--accent-ink);'), true,
        'the cue must reuse the existing accent ink token');
});

test('the check glyph is scoped to own reactions only', () => {
    // A bare `.reaction::after` would put a check on every chip in the group.
    assert.equal(css.includes('.reaction::after'), false,
        'a reaction the viewer did not pick must not carry the check');
    assert.equal(ruleFor('.reaction').includes('\\f33e'), false,
        'the base reaction rule must carry no glyph cue');
});
