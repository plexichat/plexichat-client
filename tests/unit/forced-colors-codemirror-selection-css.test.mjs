/**
 * Windows High Contrast / `forced-colors: active` CodeMirror selection
 * highlight in the artifact editor and the PlexiScript editors.
 *
 * Every CodeMirror surface here enables drawSelection() (@codemirror/view),
 * which paints the selected ranges as `.cm-selectionBackground` rectangles
 * with an author background (the base theme's light/dark washes; oneDark
 * repaints them in the artifact editor). forced-colors collapses every
 * author background to the system Canvas colour, so a selected range
 * becomes indistinguishable from unselected text. The feature stylesheets
 * therefore redraw the rectangles with an inset CanvasText outline. No
 * Highlight fill: the selected text keeps its own syntax ink, which
 * forced-colors maps to CanvasText, so a Highlight fill would strand it on
 * an illegible pair. The caret needs no redraw: `.cm-cursor` is a 1.2px
 * border, and forced-colors maps that border to CanvasText.
 *
 * Tests inspect the stylesheets (and the editor wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(path) {
    return readFileSync(new URL(path, import.meta.url), 'utf8');
}

/** Strip block comments so prose about a selector cannot satisfy a check. */
function stripComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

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

const surfaces = [
    {
        name: 'artifact editor',
        cssPath: 'src/css/features/artifact-editor.css',
        selector: '.artifact-editor-body .cm-selectionBackground',
        wiring: [
            ['src/js/artifact-editor.js', 'drawSelection(),'],
        ],
    },
    {
        name: 'PlexiScript editor',
        cssPath: 'src/css/features/plexiscript.css',
        selector: '.plexiscript-editor .cm-selectionBackground',
        wiring: [
            ['src/js/plexiscript/editor.js', 'drawSelection(),'],
            ['src/js/plexiscript/split-view-ui.js', 'drawSelection(),'],
            ['src/js/plexiscript/split-view-ui.js', "classList.add('plexiscript-editor')"],
        ],
    },
];

for (const surface of surfaces) {
    const css = stripComments(read(`../../${surface.cssPath}`));

    test(`${surface.name}: drawSelection() is live so the selection layer is painted`, () => {
        for (const [path, needle] of surface.wiring) {
            assert.equal(read(`../../${path}`).includes(needle), true,
                `${path} contains ${needle}`);
        }
    });

    test(`${surface.name}: forced-colors redraws the selection with an inset outline`, () => {
        const block = forcedColorsBlockFor(css, surface.selector);
        const rule = ruleFor(block, surface.selector);

        assert.equal(/outline:\s*1px\s+solid\s+CanvasText\s*;/.test(rule), true,
            'a 1px CanvasText outline redraws the selection rectangles');
        assert.equal(/outline-offset:\s*-1px\s*;/.test(rule), true,
            'the outline sits inside the rectangle so neighbours are not overlapped');
        assert.equal(/background(-color)?:\s*(?!none)/.test(rule), false,
            'no background fill: the selected text keeps its CanvasText ink');
        assert.equal(/Highlight/.test(rule), false,
            'no Highlight fill that would strand CanvasText token ink');
        assert.equal(rule.includes('var(--'), false,
            'author colour tokens are collapsed in forced-colors and must not be relied on');
    });

    test(`${surface.name}: normal theme is unchanged: the selection rule only exists inside forced-colors`, () => {
        assert.equal(css.split(surface.selector).length - 1, 1,
            `${surface.selector} is declared exactly once, inside the forced-colors block`);
        assert.equal(/(^|\n)\.cm-selectionBackground\s*\{/.test(css), false,
            'no unscoped base rule is introduced for the CodeMirror selection layer');
    });
}
