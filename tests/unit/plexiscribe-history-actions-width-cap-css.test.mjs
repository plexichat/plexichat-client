/**
 * Width-cap guard for the PlexiScribe history row action group.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the passkey (6ef2b249) and device (6bc07bed) caps:
 * `.plexiscribe-history-actions` in features/plexiscribe.css carried the
 * same shape, minus the explicit `flex-shrink: 0`. The history renderer
 * (src/js/plexiscribe/history-ui.js) puts Preview + Restore nowrap
 * `.btn-sm` buttons and a label input (max-width 150px) in the group,
 * which is a flex item of the `.plexiscribe-history-row` flex row. As a
 * nested flex container the group is floored at its min-content: the
 * input's `min-width: 0` cannot lower that floor, because the automatic
 * minimum is taken on the group, not on the input. At the panel width
 * a 320px viewport allows (`min(360px, calc(100vw - 32px))` = 288px,
 * minus list and row padding, with the `min-width: 0`
 * `.plexiscribe-history-meta` shrunk away) the group measured ~291px
 * against a ~250px row content box, painting ~49px past the row
 * (measured headlessly) instead of wrapping inside it. Cap the group
 * at the row width (invisible at wider widths, where max-content is
 * below the cap), let it wrap internally, and `justify-content:
 * flex-end` (a no-op at max-content) keeps each internally wrapped
 * button at the right edge the group occupies at wider widths.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscribe.css')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscribe/history-ui.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(open + 1, close);
}

test('history rows still emit Preview, Restore and the label input in one group', () => {
    assert.match(js, /actions\.className = 'plexiscribe-history-actions'/);
    for (const label of ['Preview', 'Restore']) {
        assert.ok(js.includes(`textContent = '${label}'`), `history rows still emit the ${label} button`);
    }
    assert.match(js, /previewBtn\.className = 'btn btn-secondary btn-sm'/, 'action buttons keep the nowrap .btn styling');
    assert.match(js, /restoreBtn\.className = 'btn btn-secondary btn-sm'/, 'action buttons keep the nowrap .btn styling');
    assert.match(js, /labelInput\.className = 'plexiscribe-history-label-input'/, 'the label input keeps its capped styling');
});

test('the history meta can shrink away so the actions are the overflow risk', () => {
    assert.match(
        ruleBody(css, '.plexiscribe-history-row'),
        /display:\s*flex\s*;/,
    );
    assert.match(
        ruleBody(css, '.plexiscribe-history-meta'),
        /min-width:\s*0\s*;/,
    );
    assert.match(
        ruleBody(css, '.plexiscribe-history-panel'),
        /width:\s*min\(360px, calc\(100vw - 32px\)\)\s*;/,
    );
});

test('narrower rows cap the actions group so its buttons wrap inside it', () => {
    const actions = ruleBody(css, '.plexiscribe-history-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action group wraps its buttons under the cap');
    assert.match(actions, /max-width:\s*100%\s*;/, 'the action group can never exceed the row width');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'internally wrapped buttons stay at the right edge');
});
