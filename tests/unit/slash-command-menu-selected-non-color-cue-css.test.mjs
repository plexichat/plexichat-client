/**
 * WCAG 1.4.1 (Use of Color) regression for the live slash-command menu's
 * keyboard-highlighted row.
 *
 * listeners-composer.js toggles `.selected` on the active row and mirrors it
 * to aria-selected / aria-activedescendant, but the stylesheet marked the
 * highlight with `background: var(--bg-hover)` only -- the exact wash :hover
 * paints -- so a greyscale or colour-blind sighted reader could not tell
 * which command the arrow keys had selected.
 *
 * The fix adds an inset accent bar via box-shadow on
 * `.slash-command-menu .autocomplete-item.selected`: a persistent shape cue
 * independent of hue. Original colour tokens are untouched. This test reads
 * the stylesheet and the emitter as text only (scalar/boolean assertions, no
 * DOM and no deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const JS = fileURLToPath(new URL('../../src/js/app/listeners-composer.js', import.meta.url));
const css = fs.readFileSync(CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const js = fs.readFileSync(JS, 'utf8');

/** Every declaration body whose prelude ends with the exact selector. */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const bodies = [];
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + marker.length;
        const open = css.indexOf('{', at);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
        bodies.push(css.slice(open + 1, close));
    }
    assert.ok(bodies.length > 0, `missing CSS rule: ${selector}`);
    return bodies;
}

test('the highlighted slash row keeps its original hover fill', () => {
    const shared = blocksFor('.slash-command-menu .autocomplete-item.selected')
        .find((body) => body.includes('background: var(--bg-hover)'));
    assert.ok(shared, 'the selected row must keep the existing --bg-hover fill');
    assert.doesNotMatch(shared, /box-shadow/,
        'the shared :hover/.selected wash must not paint the shape cue on hover');
});

test('the highlighted row exposes an inset accent bar as a non-colour cue', () => {
    const cue = blocksFor('.slash-command-menu .autocomplete-item.selected')
        .find((body) => body.includes('box-shadow'));
    assert.ok(cue, 'the selected row needs a box-shadow shape cue');
    assert.match(cue, /box-shadow:\s*inset 3px 0 0 var\(--accent\)\s*;/);
});

test('the bar is scoped to the selected row only', () => {
    const base = blocksFor('.slash-command-menu .autocomplete-item')[0];
    assert.doesNotMatch(base, /box-shadow/, 'idle rows must carry no bar');
    const occurrences = css.split('inset 3px 0 0 var(--accent)').length - 1;
    assert.equal(occurrences, 1, 'exactly one slash-command rule carries the bar');
});

test('JS keeps the visual state semantic', () => {
    assert.match(js, /classList\.toggle\('selected'/,
        'the emitter still toggles the selected class on the active row');
    assert.match(js, /setAttribute\('aria-selected'/,
        'the visual state still mirrors aria-selected');
});
