/**
 * Windows High Contrast / `forced-colors: active` PlexiScript file-tab drop
 * target regression.
 *
 * `.plexiscript-file-tab.drop-target` marks the tab that will receive a
 * dragged file only with `box-shadow: inset 3px 0 0 var(--accent)`.
 * forced-colors forces every box-shadow to `none`, so mid-drag the receiving
 * tab looked identical to all its siblings and the drop position was lost.
 * plexiscript.css now redraws the edge as a dashed CanvasText outline inside
 * a forced-colors block - the same shape cue the PlexiSuite launcher and
 * PlexiSum sheet-tab drop targets already use - while the normal theme keeps
 * its accent bar.
 *
 * Stylesheet-text, scalar/boolean assertions only - no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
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

const base = ruleFor(css, '.plexiscript-file-tab.drop-target');
const override = forcedColorsBlocks(css).find(({ body }) =>
    /\.plexiscript-file-tab\.drop-target\s*\{/.test(body));

test('normal-theme drop indicator is a box-shadow forced-colors strips', () => {
    assert.match(base, /box-shadow:\s*inset 3px 0 0 var\(--accent\)\s*;/,
        'the leading edge is painted only by an inset accent shadow');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the base rule has no outline to survive forced-colors');
    assert.equal(/\bborder(-(top|right|bottom|left))?\s*:/.test(base), false,
        'the base rule has no border to survive forced-colors');
});

test('forced-colors redraws the drop target with a dashed system outline', () => {
    assert.ok(override, 'expected a forced-colors rule for the drop target');
    assert.match(
        override.body,
        /\.plexiscript-file-tab\.drop-target\s*\{[^}]*outline:\s*2px dashed CanvasText\s*;/,
        'a dashed CanvasText outline marks the target by shape, not colour',
    );
    assert.match(override.body, /outline-offset:\s*-2px\s*;/,
        'the inset offset keeps the cue inside the tab strip like its siblings');
    assert.equal(override.body.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.doesNotMatch(override.body, /forced-color-adjust\s*:\s*none/,
        'the fix must not opt the tab out of forced colors');
});

test('the forced-colors override follows the base rule and leaves it intact', () => {
    assert.ok(override, 'expected a forced-colors rule for the drop target');
    const baseAt = css.indexOf('.plexiscript-file-tab.drop-target {');
    assert.ok(baseAt !== -1 && override.start > baseAt,
        'the forced-colors block must come after the base rule so it wins the cascade');
    assert.match(base, /var\(--accent\)/,
        'the normal-theme accent bar is untouched');
    assert.equal(base.includes('CanvasText'), false,
        'the base rule gained no system colour outside forced-colors');
});
