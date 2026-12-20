/**
 * Windows High Contrast / `forced-colors: active` PlexiScribe insert-table
 * size grid selection.
 *
 * `.table-grid-cell.selected` marks the chosen rows x columns in the picker
 * showInsertTable() renders (src/js/plexiscribe/dialogs.js) only with an
 * author accent border, a --bg-hover wash and --accent-ink. forced-colors
 * collapses all three to the same Canvas / CanvasText pair an idle cell
 * paints, so the selected range disappeared and the 20x12 picker read as one
 * uniform grid. entry-deferred.css now repaints selected cells with the
 * Highlight / HighlightText system pair plus a CanvasText outline - a shape
 * cue that survives forced-colors - while the normal theme keeps its tokens.
 *
 * Stylesheet-text, scalar/boolean assertions only - no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/entry-deferred.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscribe/dialogs.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced block for ${selector}`);
}

/** Every `@media (forced-colors: active)` block with its source offset. */
function forcedColorsBlocks(source) {
    const needle = '@media (forced-colors: active)';
    const blocks = [];
    let from = 0;
    for (;;) {
        const start = source.indexOf(needle, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'forced-colors block has no opening brace');
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors block');
        blocks.push({ start, body: source.slice(open + 1, end) });
        from = end + 1;
    }
    return blocks;
}

const base = ruleFor(css, '.table-grid-cell.selected');
const override = forcedColorsBlocks(css).find(({ body }) =>
    /\.table-grid-cell\.selected\s*\{/.test(body));

test('the picker keeps the selected class and aria-selected in sync', () => {
    assert.equal(js.includes('cc.classList.toggle("selected", isSelected)'), true,
        'the size grid toggles the concrete selected class');
    assert.equal(js.includes('cc.setAttribute("aria-selected", isSelected ? "true" : "false")'), true,
        'the selected range is also exposed to assistive technology');
});

test('normal-theme selection is marked only by colours forced-colors collapses', () => {
    assert.match(base, /border-color:\s*var\(--accent\)\s*;/,
        'the accent edge is the only border cue');
    assert.match(base, /background:\s*var\(--bg-hover\)\s*;/,
        'the wash is an author colour forced-colors repaints');
    assert.match(base, /color:\s*var\(--accent-ink\)\s*;/,
        'the ink is an author colour forced-colors repaints');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the base rule has no outline to survive forced-colors');
    assert.equal(/\bborder-(width|style)\s*:/.test(base), false,
        'the base rule does not change the border shape either');
});

test('forced-colors repaints the selected cells with system colours and an outline', () => {
    assert.ok(override, 'expected a forced-colors rule for the selected cells');
    assert.match(
        override.body,
        /\.table-grid-cell\.selected\s*\{[^}]*background:\s*Highlight\s*;/,
        'the selected range must be repainted with the Highlight system fill',
    );
    assert.match(
        override.body,
        /\.table-grid-cell\.selected\s*\{[^}]*color:\s*HighlightText\s*;/,
        'the selected range must use the paired HighlightText ink',
    );
    assert.match(override.body, /outline:\s*2px solid CanvasText\s*;/,
        'a CanvasText outline marks the range by shape, not colour alone');
    assert.match(override.body, /outline-offset:\s*-2px\s*;/,
        'the inset offset keeps the cue inside the 16px cell');
    assert.equal(override.body.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.doesNotMatch(override.body, /forced-color-adjust\s*:\s*none/,
        'the fix must not opt the picker out of forced colors');
});

test('the forced-colors override follows the base rule and leaves it intact', () => {
    assert.ok(override, 'expected a forced-colors rule for the selected cells');
    const baseAt = css.indexOf('.table-grid-cell.selected {');
    assert.ok(baseAt !== -1 && override.start > baseAt,
        'the forced-colors block must come after the base rule so it wins the cascade');
    assert.match(base, /var\(--accent\)/,
        'the normal-theme accent edge is untouched');
    assert.equal(base.includes('CanvasText'), false,
        'the base rule gained no system colour outside forced-colors');
});
