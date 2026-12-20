/**
 * Windows High Contrast / `forced-colors: active` CodeMirror bracket-match
 * indicators in the artifact editor.
 *
 * buildExtensions() in artifact-editor.js enables bracketMatching().
 * CodeMirror's language base theme marks the matched pair only with a
 * translucent background on `.cm-matchingBracket` (teal) and
 * `.cm-nonmatchingBracket` (red), and the oneDark theme repaints both with
 * another translucent fill. forced-colors collapses every author background
 * to the system Canvas colour, so the pair marker disappears and the
 * brackets read like ordinary punctuation. artifact-editor.css therefore
 * redraws both with an inset CanvasText outline. No Highlight fill: the
 * bracket glyph keeps its own syntax ink, which forced-colors maps to
 * CanvasText, so a Highlight fill would strand it on an illegible pair.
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

const matchingSelector = '.artifact-editor-body .cm-matchingBracket';
const nonmatchingSelector = '.artifact-editor-body .cm-nonmatchingBracket';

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

test('bracketMatching is live in the artifact editor', () => {
    assert.equal(editorJs.includes('bracketMatching(),'), true,
        'the editor enables CodeMirror bracket matching');
    assert.equal(editorJs.includes('foldGutter(),'), true,
        'the editor is the CodeMirror surface with the fold gutter');
    assert.equal(editorJs.includes('oneDark'), true,
        'the dark theme repaints the bracket fills on top of the base theme');
});

test('forced-colors redraws matching and non-matching brackets with an inset outline', () => {
    const block = forcedColorsBlockFor(css, matchingSelector);
    const matching = ruleFor(block, matchingSelector);
    const nonmatching = ruleFor(block, nonmatchingSelector);

    assert.equal(block.includes(nonmatchingSelector), true,
        'the forced block covers the unbalanced-bracket state too');
    assert.equal(/outline:\s*1px\s+solid\s+CanvasText\s*;/.test(matching), true,
        'a 1px CanvasText outline redraws the matched pair');
    assert.equal(/outline-offset:\s*-1px\s*;/.test(matching), true,
        'the matched outline sits inside the glyph box so neighbours are not overlapped');
    assert.equal(/outline:\s*2px\s+solid\s+CanvasText\s*;/.test(nonmatching), true,
        'the unbalanced bracket keeps a thicker outline so the error state stays distinct');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(nonmatching), true,
        'the unbalanced outline is also inset');
    for (const [name, body] of [['matching', matching], ['non-matching', nonmatching]]) {
        assert.equal(/background(-color)?:\s*(?!none)/.test(body), false,
            `no background fill on the ${name} bracket: token ink stays CanvasText`);
        assert.equal(/Highlight/.test(body), false,
            `no Highlight fill on the ${name} bracket`);
        assert.equal(body.includes('var(--'), false,
            `author colour tokens are collapsed in forced-colors and must not be relied on for the ${name} bracket`);
    }
});

test('normal theme is unchanged: the state rules only exist inside forced-colors', () => {
    for (const sel of [matchingSelector, nonmatchingSelector]) {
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
    assert.equal(/(^|\n)\.cm-(non)?matchingBracket\s*\{/.test(css), false,
        'no unscoped base rule is introduced for the CodeMirror state classes');
});
