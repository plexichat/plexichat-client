/**
 * WCAG 1.4.1 (Use of Color) regression for the slash-command autocomplete's
 * highlighted row.
 *
 * listeners-composer.js injects `.slash-command-menu .autocomplete-item.selected`
 * with `background: var(--accent);` only — the arrow-key/hover highlight had
 * no shape or text cue, so a greyscale or colour-blind reader could not tell
 * which command was selected. JS toggles `.selected` and mirrors it to
 * `aria-selected` / `aria-activedescendant`, but the painted state was hue
 * alone.
 *
 * The fix adds an inset left bar (box-shadow) on the selected row only; the
 * accent fill is untouched. The ink was later switched from literal white
 * to the canonical on-accent token for AA (see the contrast regression
 * test). Scalar string assertions only — no happy-dom DOM construction or
 * deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const composerSrc = readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url),
    'utf8',
);

const SELECTOR = '.slash-command-menu .autocomplete-item.selected';
const CUE = 'box-shadow: inset 3px 0 0 var(--color-primary-contrast, #000)';

/** Declaration body of the injected `.selected` rule (brace-balanced). */
function selectedRule() {
    const marker = `${SELECTOR} {`;
    const at = composerSrc.indexOf(marker);
    assert.notEqual(at, -1, 'injected selected rule not found');
    const open = composerSrc.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < composerSrc.length; i += 1) {
        if (composerSrc[i] === '{') depth += 1;
        else if (composerSrc[i] === '}') {
            depth -= 1;
            if (depth === 0) return composerSrc.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block for injected selected rule');
}

/** Declaration body of the injected idle `.autocomplete-item` rule. */
function idleRule() {
    const marker = '.slash-command-menu .autocomplete-item {';
    const at = composerSrc.indexOf(marker);
    assert.notEqual(at, -1, 'injected idle item rule not found');
    const open = composerSrc.indexOf('{', at);
    const close = composerSrc.indexOf('}', open);
    return composerSrc.slice(open + 1, close);
}

test('the selected slash command keeps its accent fill and AA ink', () => {
    const rule = selectedRule();
    assert.match(rule, /background:\s*var\(--accent\)/, 'accent fill untouched');
    // Was literal white: 1.71:1-2.76:1 on --accent across themes. The
    // on-accent ink now clears AA -- see
    // slash-selected-accent-ink-contrast-css.test.mjs.
    assert.match(rule, /color:\s*var\(--color-primary-contrast\)\s*;/,
        'ink must be the canonical on-accent token, not white');
    assert.doesNotMatch(rule, /color:\s*(white|#fff\b|#ffffff)\b/i,
        'literal white must not return as the selected ink');
});

test('the selected row carries an inset left bar as a non-colour cue', () => {
    const rule = selectedRule();
    assert.equal(rule.includes(CUE), true,
        'a 3px inset bar marks the highlighted row by shape, not hue');
});

test('the cue is scoped to the selected row only', () => {
    assert.equal(idleRule().includes('box-shadow'), false,
        'idle suggestion rows must carry no selection bar');
    const occurrences = composerSrc.split(CUE).length - 1;
    assert.equal(occurrences, 1, 'exactly one rule carries the bar (the selected row)');
});

test('JS keeps the selection semantic intact', () => {
    assert.match(composerSrc, /classList\.toggle\('selected', isSelected\)/);
    assert.match(composerSrc, /setAttribute\('aria-selected', isSelected \? 'true' : 'false'\)/);
    assert.match(composerSrc, /setAttribute\('aria-activedescendant', active\.id\)/);
});
