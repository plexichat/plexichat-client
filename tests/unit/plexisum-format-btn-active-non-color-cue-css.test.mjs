/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSum formatting-toolbar
 * toggle buttons (`.plexisum-format-btn`, built in
 * src/js/suite/apps/plexisum/workspace/surface.js and synced in editing.js).
 *
 * Bold / Italic / Underline and the three alignment buttons are icon-only
 * toggles. Their on/off state is mirrored to `aria-pressed` (assistive tech)
 * and to the `.is-active` class (sighted users). The base rule carries only a
 * 1px transparent border and no shape/typographic cue, and the `.is-active`
 * rule changed only `background`, `border-color` and `color` -- all hue /
 * lightness cues. Each button keeps its own glyph in either state, so a
 * colour-blind or greyscale sighted reader could not tell whether a toggle
 * was on.
 *
 * The fix adds an inset bottom bar (box-shadow) to the active state: a shape
 * cue that carries the state without hue. All original colour tokens and the
 * aria-pressed wiring are untouched. Scalar string/attribute assertions only
 * -- no DOM construction or deep diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8');
const editingJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url),
    'utf8',
);
const surfaceJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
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

test('is-active is the live pressed marker on PlexiSum format toggles', () => {
    assert.equal(editingJs.includes("boldBtn.classList.toggle('is-active', bold);"), true);
    assert.equal(editingJs.includes("italicBtn.classList.toggle('is-active', italic);"), true);
    assert.equal(editingJs.includes("underlineBtn.classList.toggle('is-active', underline);"), true);
    assert.equal(editingJs.includes("button.classList.toggle('is-active', selected);"), true);
    assert.equal(editingJs.includes('setFormatPressed(boldBtn, bold);'), true);
    assert.equal(surfaceJs.includes('setFormatPressed(button, false);'), true);
});

test('base format button has no shape or typographic cue to fall back on', () => {
    const base = ruleFor(css, '.plexisum-format-btn');
    assert.equal(base.includes('border: 1px solid transparent;'), true);
    assert.equal(/\b(box-shadow|outline|font-weight)\s*:/.test(base), false,
        'the idle button carries no shape/typographic cue');
});

test('active format button keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(css, '.plexisum-format-btn.is-active');
    assert.equal(active.includes('background: var(--accent-soft, var(--bg-hover));'), true);
    assert.equal(active.includes('border-color: var(--accent);'), true);
    assert.equal(active.includes('color: var(--accent-ink);'), true);
});

test('active format button carries an inset bottom bar as a non-colour cue', () => {
    assert.equal(
        /box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i.test(ruleFor(css, '.plexisum-format-btn.is-active')),
        true,
        'the persistent on state must be marked by shape, not hue alone',
    );
});

test('the non-colour cue is exclusive to the active state', () => {
    const hover = ruleFor(css, '.plexisum-format-btn:hover,\n.plexisum-format-btn:focus-visible');
    assert.equal(/box-shadow/.test(hover), false,
        'hover/focus must not reuse the selection cue');
});
