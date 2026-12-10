/**
 * Windows High Contrast / `forced-colors: active` mention-autocomplete
 * selected-row regression.
 *
 * `.mention-item.selected` marks the arrow-key cursor in the @mention
 * dropdown only with an author `--accent` fill, white ink and an inset
 * box-shadow bar. forced-colors collapses the fill to the system Canvas
 * colour, forces the ink to CanvasText and drops the shadow, so the selected
 * row becomes visually identical to its siblings while Enter still picks it.
 * mentions.css now redraws the selected row with the Highlight /
 * HighlightText system pair plus a CanvasText edge inside a forced-colors
 * block, leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no
 * DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/mentions.css', import.meta.url),
    'utf8',
);

const selected = '.mention-item.selected';

/** Declaration body for an exact selector prelude (brace-balanced). The
 *  prelude can appear both in a shared rule and on its own, so callers choose
 *  the occurrence they mean. */
function ruleAt(source, sel, occurrence = 0) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = [...source.matchAll(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`, 'g'))];
    assert.ok(matches[occurrence], `${sel} (occurrence ${occurrence}) not found`);
    const open = matches[occurrence].index + matches[occurrence][0].length - 1;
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

/** Declaration body of the standalone normal-theme `.mention-item.selected`
 *  rule: the occurrence carrying the accent fill (the forced-colors
 *  occurrence further down carries system colours instead). */
function selectedRule(source) {
    for (let occurrence = 0; ; occurrence += 1) {
        let body;
        try {
            body = ruleAt(source, selected, occurrence);
        } catch {
            break;
        }
        if (body.includes('var(--accent)')) return body;
    }
    throw new Error('accent .mention-item.selected rule not found');
}

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1,
        'expected a forced-colors media block in mentions.css');
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

test('normal-theme selected row is colour-only with a shadow bar', () => {
    const body = selectedRule(css);

    assert.equal(/background:\s*var\(--accent\)\s*;/.test(body), true,
        'selected state relies on an author background token');
    assert.equal(/color:\s*var\(--color-primary-contrast\)\s*;/.test(body), true,
        'selected state relies on an author ink colour (AA on-accent token)');
    assert.equal(/box-shadow:\s*inset\s+3px\s+0\s+0/.test(body), true,
        'the only shape cue is an inset box-shadow');
    assert.equal(/(^|[^-])(border|outline)\s*:/.test(body), false,
        'the selected rule sets no real border/outline of its own');

    const item = ruleAt(css, '.mention-item');
    assert.equal(/border\s*:/.test(item), false,
        'the base row has no border that could survive forced-colors');
});

test('forced-colors redraws the selected row with system colours and an edge', () => {
    const block = forcedColorsBlock(css);

    assert.equal(block.includes(selected), true,
        `${selected} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the selected row a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/outline:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the selected row distinct even on uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf(`${selected} {`);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base rule');
    const body = selectedRule(css);
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(body), true,
        'the base rule still uses its original theme token for background');
    assert.equal(/color:\s*var\(--color-primary-contrast\)\s*;/.test(body), true,
        'the base rule uses the AA on-accent ink (was literal white, 1.69:1-2.92:1)');
});
