/**
 * Windows High Contrast / `forced-colors: active` artifact-editor
 * active-line and active-line-gutter markers.
 *
 * artifact-editor.js enables CodeMirror highlightActiveLine() /
 * highlightActiveLineGutter() alongside lineNumbers() and foldGutter().
 * artifact-editor.css marks the cursor line only with a
 * `--surface-selected` wash on `.cm-activeLine`, while the gutter cell is
 * painted by CodeMirror's base theme (repainted by oneDark) on
 * `.cm-activeLineGutter`. forced-colors collapses every author background
 * to Canvas, so the active line and its gutter number become
 * indistinguishable from every other line and number -- the same collapse
 * the PlexiScript active-line redraw fixed for `.plexiscript-editor`.
 * artifact-editor.css therefore redraws both with an inset 1px CanvasText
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
    new URL('../../src/css/features/artifact-editor.css', import.meta.url),
    'utf8',
);
const editorJs = readFileSync(
    new URL('../../src/js/artifact-editor.js', import.meta.url),
    'utf8',
);

const lineSelector = '.artifact-editor-body .cm-activeLine';
const gutterSelector = '.artifact-editor-body .cm-activeLineGutter';
const wash = 'background: var(--surface-selected);';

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

/** Remove every `@media (forced-colors: active)` block (brace-balanced). */
function withoutForcedColors(source) {
    let out = source;
    const marker = '@media (forced-colors: active)';
    let at;
    while ((at = out.indexOf(marker)) !== -1) {
        const open = out.indexOf('{', at);
        let depth = 0;
        let close = -1;
        for (let i = open; i < out.length; i += 1) {
            if (out[i] === '{') depth += 1;
            else if (out[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        out = out.slice(0, at) + out.slice(close + 1);
    }
    return out;
}

test('cm-activeLine / cm-activeLineGutter are the live active-line markers', () => {
    assert.equal(editorJs.includes('highlightActiveLine(),'), true,
        'the editor enables the CodeMirror active-line highlight');
    assert.equal(editorJs.includes('highlightActiveLineGutter(),'), true,
        'the editor enables the CodeMirror active-line gutter highlight');
    assert.equal(editorJs.includes('lineNumbers(),'), true,
        'the number gutter that receives the active-line class is mounted');
    assert.equal(editorJs.includes('foldGutter(),'), true,
        'the fold gutter shares the same gutter strip');
    assert.equal(css.includes(wash), true,
        'the active line is normally marked only with the token wash');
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

test('normal theme is unchanged: the outline only lives inside forced-colors', () => {
    const plain = withoutForcedColors(css);
    assert.equal(plain.split(lineSelector).length - 1, 1,
        'the token wash is the only normal-theme active-line rule');
    assert.equal(ruleFor(plain, lineSelector).includes(wash), true,
        'the normal-theme active line still uses --surface-selected');
    assert.equal(plain.includes(gutterSelector), false,
        'no normal-theme rule is introduced for the gutter cell');
    assert.equal(plain.includes('outline: 1px solid CanvasText'), false,
        'the CanvasText outline does not leak outside forced-colors');
});
