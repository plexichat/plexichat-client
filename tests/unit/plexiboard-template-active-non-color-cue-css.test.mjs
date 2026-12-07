/**
 * WCAG 1.4.1 (Use of Color) regression for the active PlexiBoard template
 * choice card (`.plexiboard-template.is-active` in
 * src/css/features/artifacts.css).
 *
 * The active card was marked only by an accent border and a purple background
 * wash, and the hover rule paints that same purple edge — so a greyscale or
 * colour-blind sighted reader could not tell which template was chosen
 * (`aria-pressed` helps assistive tech only; every card keeps its own icon).
 * The fix pins a small Phosphor check glyph to the active card as a shape cue
 * and anchors the card; every original colour token is left untouched.
 *
 * Scalar string/attribute assertions only — no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
);

const selector = '.plexiboard-template.is-active';

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

test('active template card keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(css, selector);
    assert.equal(/border-color:\s*#b78bff\s*;/.test(active), true,
        'the accent border must stay untouched');
    assert.equal(/background:\s*rgb\(175 122 255 \/ 0\.1\)\s*;/.test(active), true,
        'the selected wash must stay untouched');
});

test('selection shares its purple edge with hover, so it needs a shape cue', () => {
    const active = ruleFor(css, selector);
    const hover = ruleFor(css, '.plexiboard-template:hover:not(:disabled)');
    assert.equal(/border-color:\s*rgb\(175 122 255 \/ 0\.5\)\s*;/.test(hover), true,
        'hover paints the same purple edge: colour alone cannot mark the selection');
    assert.equal(/(box-shadow|outline|font-weight)\s*:/.test(active), false,
        'the active rule itself still carries no shape/typographic cue');
});

test('active template card exposes a Phosphor check glyph as a non-colour cue', () => {
    const cue = ruleFor(css, `${selector}::after`);
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('position: absolute;'), true,
        'the glyph must be pinned to the card corner');
    assert.equal(cue.includes('top: var(--space-xs);'), true);
    assert.equal(cue.includes('right: var(--space-xs);'), true);
    assert.equal(cue.includes('color: var(--accent-ink);'), true,
        'reuse the existing themed accent ink token');
});

test('the card anchors the glyph and inactive cards carry none', () => {
    assert.equal(ruleFor(css, '.plexiboard-template').includes('position: relative;'), true,
        'the card must anchor the absolutely positioned check');
    assert.equal(ruleFor(css, '.plexiboard-template').includes('\\f33e'), false,
        'the base card rule must carry no glyph cue');
});
