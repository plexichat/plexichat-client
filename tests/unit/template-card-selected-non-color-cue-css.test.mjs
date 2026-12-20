/**
 * WCAG 1.4.1 (Use of Color) regression for the server-template choice card
 * (`.template-option input:checked + .template-card` in
 * src/css/components/modals-deferred.css).
 *
 * The native radio is display:none and the checked rule changed only
 * `border-color` and `background`, while `.template-card:hover` paints that
 * exact same accent border. A greyscale or colour-blind sighted reader could
 * not tell which template was selected. The fix pins a small Phosphor check
 * glyph to the checked card as a shape cue and anchors the card; every
 * original colour token (and the forced-colors fix) is left untouched.
 *
 * Scalar string/attribute assertions only — no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/modals-deferred.css', import.meta.url),
    'utf8',
);

const selector = '.template-option input:checked + .template-card';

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

test('checked template card keeps its original colour tokens (no restyle)', () => {
    const checked = ruleFor(css, selector);
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(checked), true,
        'the accent border must stay untouched');
    assert.equal(/background:\s*var\(--bg-hover\)\s*;/.test(checked), true,
        'the selected fill must stay untouched');
});

test('selection shares its accent edge with hover, so it needs a shape cue', () => {
    const checked = ruleFor(css, selector);
    const hover = ruleFor(css, '.template-card:hover');
    const input = ruleFor(css, '.template-option input');
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(hover), true,
        'hover paints the same edge: colour alone cannot mark the selection');
    assert.equal(/display:\s*none\s*;/.test(input), false,
        'the native radio stays keyboard-focusable (clipped, not display:none)');
    assert.equal(/clip-path:\s*inset\(50%\)\s*;/.test(input), true,
        'the native radio is clipped to 1px, so no checked glyph survives');
    assert.equal(/(box-shadow|outline|font-weight)\s*:/.test(checked), false,
        'the checked rule itself still carries no shape/typographic cue');
});

test('checked template card exposes a Phosphor check glyph as a non-colour cue', () => {
    const cue = ruleFor(css, `${selector}::after`);
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('position: absolute;'), true,
        'the glyph must be pinned to the card corner');
    assert.equal(cue.includes('top: var(--space-xs);'), true);
    assert.equal(cue.includes('inset-inline-end: var(--space-xs);'), true);
    assert.equal(cue.includes('color: var(--accent-ink);'), true,
        'reuse the existing themed accent ink token');
});

test('the card anchors the glyph and unselected cards carry none', () => {
    assert.equal(ruleFor(css, '.template-card').includes('position: relative;'), true,
        'the card must anchor the absolutely positioned check');
    assert.equal(ruleFor(css, '.template-card').includes('\\f33e'), false,
        'the base card rule must carry no glyph cue');
    const media = css.indexOf('@media (forced-colors: active)');
    assert.equal(media > css.indexOf(`${selector} {`), true,
        'the forced-colors block must stay after the base checked rule');
});
