/**
 * Windows High Contrast / `forced-colors: active` command-palette active row.
 *
 * Both palettes mark the keyboard-active option with an author background
 * (`--bg-hover`) plus an inset bar drawn as a `box-shadow`
 * (`var(--accent)` for the shared `.pcx-palette-item`, `currentcolor` for the
 * dialog-backed `.pcx-command-option`). forced-colors collapses author
 * backgrounds to Canvas and strips box-shadows, so the active row became
 * visually identical to every other row and arrow-key navigation lost its
 * sighted cue. The stylesheets now redraw the active row with a system-colour
 * outline inside a forced-colors block, leaving normal themes untouched.
 *
 * Scalar text assertions only -- reads the stylesheets/JS as text, no DOM
 * construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const PALETTE_CORE_CSS = read('../../src/css/components/palette-core.css').replace(/\/\*[\s\S]*?\*\//g, '');
const COMMAND_PALETTE_CSS = read('../../src/css/components/command-palette.css').replace(/\/\*[\s\S]*?\*\//g, '');
const PALETTE_JS = read('../../src/js/ui/palette-core.js');
const COMMAND_JS = read('../../src/js/ui/command-palette.js');

/**
 * Declaration bodies of every rule whose prelude ends with the exact
 * selector. Grouped rules (`a, b { ... }`) match only for their last
 * selector, exactly like the cascade reads them.
 */
function blocksFor(css, selector) {
    const marker = `${selector} {`;
    const bodies = [];
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + marker.length;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    bodies.push(css.slice(open + 1, i));
                    break;
                }
            }
        }
    }
    assert.ok(bodies.length > 0, `missing CSS rule: ${selector}`);
    return bodies;
}

/** Bodies of every `@media (forced-colors: active)` block, brace-balanced. */
function forcedColorsBlocks(css) {
    const marker = '@media (forced-colors: active)';
    const blocks = [];
    let start = css.indexOf(marker);
    while (start !== -1) {
        const open = css.indexOf('{', start);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    blocks.push(css.slice(open + 1, i));
                    break;
                }
            }
        }
        start = css.indexOf(marker, start + marker.length);
    }
    return blocks;
}

/** The forced-colors block whose selector prelude covers every given selector. */
function forcedColorsBlockFor(css, selectors) {
    const block = forcedColorsBlocks(css).find((body) =>
        selectors.every((selector) => body.includes(selector)));
    assert.ok(block, `expected a forced-colors rule covering ${selectors.join(', ')}`);
    return block;
}

function assertSystemOutline(block) {
    assert.match(block, /outline:\s*2px solid Highlight\s*;/,
        'the active cue must use the Highlight system colour, which forced-colors keeps');
    assert.match(block, /outline-offset:\s*-2px\s*;/,
        'the outline is inset so the scroll container cannot clip it');
    assert.doesNotMatch(block, /var\(--/,
        'author tokens collapse in forced-colors and must not drive the cue');
}

test('normal theme still marks the active row with the box-shadow bar', () => {
    for (const [name, css] of [
        ['palette-core.css', PALETTE_CORE_CSS],
        ['command-palette.css', COMMAND_PALETTE_CSS],
    ]) {
        assert.ok(
            blocksFor(css, ".pcx-palette-item[aria-selected='true']")
                .some((body) => /box-shadow:\s*inset 2px 0 0 var\(--accent\)\s*;/.test(body)),
            `${name}: the original shared-palette cue must stay`,
        );
    }
    assert.ok(
        blocksFor(COMMAND_PALETTE_CSS, ".pcx-command-option[aria-selected='true']")
            .some((body) => /box-shadow:\s*inset 2px 0 0 currentcolor\s*;/.test(body)),
        'the dialog-backed option keeps its currentColor bar',
    );
});

test('shared palette redraws the active row for forced-colors', () => {
    for (const css of [PALETTE_CORE_CSS, COMMAND_PALETTE_CSS]) {
        const block = forcedColorsBlockFor(css, [
            '.pcx-palette-item.is-active',
            ".pcx-palette-item[aria-selected='true']",
        ]);
        assertSystemOutline(block);
    }
});

test('dialog-backed option redraws its active state for forced-colors', () => {
    const block = forcedColorsBlockFor(COMMAND_PALETTE_CSS, [
        '.pcx-command-option.is-active',
        ".pcx-command-option[aria-selected='true']",
    ]);
    assertSystemOutline(block);
});

test('JS still sets both the class and the semantic selected state', () => {
    for (const js of [PALETTE_JS, COMMAND_JS]) {
        assert.match(js, /classList\.toggle\('is-active'/,
            'the active row is still tagged .is-active');
        assert.match(js, /setAttribute\('aria-selected'/,
            'the active row is still mirrored to aria-selected');
    }
});
