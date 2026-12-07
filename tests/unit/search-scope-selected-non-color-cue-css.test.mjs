/**
 * WCAG 1.4.1 (Use of Color) regression for the search-scope filter chips.
 *
 * `message-ui.js` renders three `.scope-btn` chips ("This channel",
 * "This server", "Everywhere"). The selected one gets only `.active`, and in
 * voice.css that class changed just the background, ink and border colour.
 * The label text is identical in either state and the buttons carry no
 * aria-pressed or glyph, so the selection was conveyed by colour alone: a
 * greyscale / colour-blind sighted reader could not tell which scope was
 * active. (aria-pressed/label would only help assistive tech anyway.)
 *
 * The fix adds a small Phosphor check glyph via ::before using existing
 * tokens, and the selected label now uses the shared label-on-accent ink
 * token (literal white measured ~1.85:1 on the light accent fill). This test
 * reads the stylesheet as text only (scalar/boolean, no DOM or deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/voice.css', import.meta.url),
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
    throw new Error(`${selector} not found in voice.css`);
}

test('selected scope chip keeps its accent fill and uses label-on-accent ink', () => {
    const active = ruleFor('.search-modal-content .scope-btn.active');
    assert.equal(active.includes('background: var(--accent)'), true,
        'the accent fill must stay untouched');
    assert.equal(active.includes('color: var(--color-primary-contrast)'), true,
        'the label must use the dark label-on-accent token; literal white measured ~1.85:1');
    assert.equal(active.includes('border-color: var(--accent)'), true,
        'the accent border must stay untouched');
});

test('selected scope chip exposes a check glyph as a non-colour cue', () => {
    const cue = ruleFor('.search-modal-content .scope-btn.active::before');
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('color: var(--color-primary-contrast);'), true,
        'the cue must reuse the existing label-on-accent ink token');
});

test('the check glyph is scoped to the selected chip only', () => {
    // A bare `.scope-btn::before` would put a check on every scope chip.
    assert.equal(css.includes('.search-modal-content .scope-btn::before'), false,
        'an unselected chip must not carry the check');
    assert.equal(ruleFor('.search-modal-content .scope-btn').includes('\\f33e'), false,
        'the base chip rule must carry no glyph cue');
});
