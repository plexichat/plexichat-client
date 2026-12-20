/**
 * Windows High Contrast / `forced-colors: active` PlexiScript editor
 * active-line and active-line-gutter markers.
 *
 * editor.js enables CodeMirror highlightActiveLine() /
 * highlightActiveLineGutter() and its _plexiscriptTheme marks the
 * cursor line only with a 10% accent wash (color-mix) on
 * `.cm-activeLine` / `.cm-activeLineGutter`. forced-colors collapses
 * that wash to Canvas, so the active line and its gutter number become
 * indistinguishable from every other line -- the same collapse the
 * debug-gutter paused-line redraw fixed for `.is-current`.
 * plexiscript.css therefore redraws both with an inset 1px CanvasText
 * outline. No Highlight fill: syntax token spans inside the line carry
 * their own ink, which forced-colors maps to CanvasText, so a Highlight
 * fill would strand them on an illegible pair.
 *
 * Tests inspect the stylesheet (and the editor wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const editorJs = readFileSync(
    new URL('../../src/js/plexiscript/editor.js', import.meta.url),
    'utf8',
);

const lineSelector = '.plexiscript-editor .cm-activeLine';
const gutterSelector = '.plexiscript-editor .cm-activeLineGutter';
const wash = "backgroundColor: 'color-mix(in srgb, var(--plexiscript-accent, #6366f1) 10%, transparent)'";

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

test('cm-activeLine / cm-activeLineGutter are the live active-line markers', () => {
    assert.equal(editorJs.includes('highlightActiveLine(),'), true,
        'the editor enables the CodeMirror active-line highlight');
    assert.equal(editorJs.includes('highlightActiveLineGutter(),'), true,
        'the editor enables the CodeMirror active-line gutter highlight');
    assert.equal(editorJs.includes("'.cm-activeLine': {"), true,
        'the theme styles the active line');
    assert.equal(editorJs.includes("'.cm-activeLineGutter': {"), true,
        'the theme styles the active-line gutter cell');
    assert.equal(editorJs.split(wash).length - 1, 2,
        'both markers are painted only with the translucent accent wash');
});

test('forced-colors redraws the active line and its gutter cell with an inset outline', () => {
    const block = forcedColorsBlockFor(css, lineSelector);
    const line = ruleFor(block, lineSelector);
    const gutter = ruleFor(block, gutterSelector);

    assert.equal(block.includes(gutterSelector), true,
        'the forced block covers the active-line gutter cell');
    for (const [name, body] of [['active line', line], ['active-line gutter', gutter]]) {
        assert.equal(/outline:\s*1px\s+solid\s+CanvasText\s*;/.test(body), true,
            `an inset 1px CanvasText outline redraws the ${name} edge`);
        assert.equal(/outline-offset:\s*-1px\s*;/.test(body), true,
            `the outline sits inside the ${name} so neighbours are not overlapped`);
        assert.equal(/background:\s*Highlight/.test(body), false,
            `no Highlight fill on the ${name}: token spans keep CanvasText ink`);
        assert.equal(body.includes('var(--'), false,
            `author colour tokens are collapsed in forced-colors and must not be relied on for the ${name}`);
    }
});

test('normal theme is unchanged: no base rule gains the outline outside forced-colors', () => {
    for (const sel of [lineSelector, gutterSelector]) {
        let from = 0;
        let seen = 0;
        while (true) {
            const at = css.indexOf(sel, from);
            if (at === -1) break;
            seen += 1;
            const before = css.slice(0, at);
            const markerAt = before.lastIndexOf('@media (forced-colors: active)');
            const blockClose = before.lastIndexOf('\n}\n', markerAt);
            assert.equal(markerAt !== -1 && markerAt > blockClose, true,
                `${sel} must only appear inside a forced-colors block`);
            from = at + sel.length;
        }
        assert.equal(seen >= 1, true, `${sel} is redrawn under forced-colors`);
    }
    assert.equal(css.includes(wash), false,
        'the translucent wash still lives only in the CodeMirror theme, not duplicated into the stylesheet');
});
