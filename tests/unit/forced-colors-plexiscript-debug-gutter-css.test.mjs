/**
 * Windows High Contrast / `forced-colors: active` PlexiScript debug
 * workbench gutter step markers.
 *
 * debug-workbench.js renderGutter() marks the currently paused line with
 * `.is-current` and breakpoint lines with `.has-breakpoint` on each
 * `.plexiscript-debug-gutter-line`. In the normal theme the paused line
 * is marked only with an accent-soft fill plus accent ink, and a
 * breakpoint row only with error ink. forced-colors collapses every
 * author fill and ink colour to Canvas / CanvasText, so the paused line
 * -- whose glyph (empty, from breakpoints.js) and text are identical to
 * an ordinary row -- would become indistinguishable from every other
 * line, and a breakpoint row would lose its ink cue. This is the same
 * current-step collapse the snapshot-stage, chart-wizard, data-export
 * timeline and operation-history redraws fixed for their chips.
 * plexiscript.css therefore redraws the paused line with the Highlight /
 * HighlightText pair plus an inset 1px CanvasText outline, and gives
 * breakpoint rows the Highlight ink the sibling status pills use.
 *
 * Tests inspect the stylesheet (and the gutter wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const workbenchJs = readFileSync(
    new URL('../../src/js/plexiscript/debug-workbench.js', import.meta.url),
    'utf8',
);
const breakpointsJs = readFileSync(
    new URL('../../src/js/plexiscript/breakpoints.js', import.meta.url),
    'utf8',
);

const currentSelector = '.plexiscript-debug-gutter-line.is-current';
const breakpointSelector = '.plexiscript-debug-gutter-line.has-breakpoint';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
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

/** Body of the forced-colors media block whose text covers `sel`. */
function forcedColorsBlockFor(source, sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = source.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = source.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('has-breakpoint / is-current are the live gutter step markers', () => {
    assert.equal(
        workbenchJs.includes("(row.breakpoint ? ' has-breakpoint' : '')"), true,
        'breakpoint gutter rows are rendered with .has-breakpoint');
    assert.equal(
        workbenchJs.includes("(row.current ? ' is-current' : '')"), true,
        'the paused gutter line is rendered with .is-current');
    assert.equal(
        breakpointsJs.includes('current: line === current'), true,
        'the current flag marks exactly one paused line');
    assert.equal(
        breakpointsJs.includes("'\\u25cf'"), true,
        'breakpoint rows draw the filled-circle glyph; current rows draw the same glyph as ordinary rows');
});

test('normal theme marks the paused line with author colours only', () => {
    const current = ruleFor(css, currentSelector);
    const breakpoint = ruleFor(css, breakpointSelector);

    assert.equal(/background:\s*var\(--accent-soft,/.test(current), true,
        'the paused line is marked only by an accent-soft author fill');
    assert.equal(current.includes('color: var(--accent);'), true,
        'the paused line ink collapses to CanvasText under forced-colors');
    assert.equal(breakpoint.includes('color: var(--error);'), true,
        'a breakpoint row is marked only by its error author ink');
    assert.equal(current.includes('Highlight'), false,
        'the base current rule gained no system colour outside forced-colors');
    assert.equal(breakpoint.includes('Highlight'), false,
        'the base breakpoint rule gained no system colour outside forced-colors');
});

test('forced-colors redraws the paused line and re-inks breakpoint rows', () => {
    const block = forcedColorsBlockFor(css, currentSelector);
    const current = ruleFor(block, currentSelector);
    const breakpoint = ruleFor(block, breakpointSelector);

    assert.equal(block.includes(breakpointSelector), true,
        'the forced block covers the breakpoint gutter rows');
    assert.equal(/background:\s*Highlight\s*;/.test(current), true,
        'Highlight gives the paused line a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(current), true,
        'gutter ink must stay legible on the Highlight fill');
    assert.equal(/outline:\s*1px\s+solid\s+CanvasText\s*;/.test(current), true,
        'an inset 1px CanvasText outline redraws the edge without changing row geometry');
    assert.equal(/outline-offset:\s*-1px\s*;/.test(current), true,
        'the outline sits inside the row so neighbours are not overlapped');
    assert.equal(/color:\s*Highlight\s*;/.test(breakpoint), true,
        'breakpoint rows get the Highlight ink the sibling status pills use');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(
        block.indexOf(breakpointSelector) < block.indexOf(currentSelector), true,
        'the current rule follows the breakpoint rule so a paused breakpoint line keeps HighlightText');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const currentIndex = css.indexOf(`${currentSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', currentIndex);
    assert.equal(mediaIndex > currentIndex, true,
        'the forced-colors block must come after the base current rule');

    const current = ruleFor(css, currentSelector);
    assert.equal(current.includes('color: var(--accent);'), true,
        'the base current rule still uses its original author ink token');
    assert.equal(/outline:/.test(current), false,
        'the base current rule gained no outline outside forced-colors');
});
