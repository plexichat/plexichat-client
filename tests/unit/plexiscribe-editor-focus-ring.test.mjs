/**
 * WCAG 2.4.7 / 1.4.11 regression for the PlexiScribe page editor.
 *
 * `.plexiscribe-editor` is a contenteditable div, so it is a keyboard-focusable
 * text control. Its base rule declares `outline: none` and plexiscribe.css is
 * loaded after base/reset.css, so the equal-specificity global `:focus-visible`
 * ring cannot reach it. The only focus treatment was a 1px border-colour change
 * shared with mouse focus - a colour-only cue with no visible focus ring.
 *
 * The fix adds a scoped `:focus-visible` rule with a real inset outline using
 * the existing `--ring` token (the same approach as the ruler margin handles).
 * Inset keeps the ring inside the page box and leaves the paper elevation
 * shadow untouched. Tests read files as text and assert scalar/boolean facts;
 * they never build a DOM or deep-diff DOM nodes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const needle = `${selector} {`;
    const at = css.indexOf(needle);
    assert.notEqual(at, -1, `${selector} not found in plexiscribe.css`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('the editor is a focusable contenteditable region', () => {
    const source = readFileSync(
        new URL('../../src/js/plexiscribe/editor.js', import.meta.url),
        'utf8',
    );
    assert.equal(/editorEl\.className\s*=\s*['"]plexiscribe-editor['"]/.test(source), true);
    assert.equal(/editorEl\.contentEditable\s*=/.test(source), true);
});

test('the base editor rule still strips the default outline', () => {
    assert.equal(/outline:\s*none\s*;/.test(ruleFor('.plexiscribe-editor')), true);
});

test('keyboard focus gets a real, theme-aware inset ring', () => {
    const focus = ruleFor('.plexiscribe-editor:focus-visible');
    assert.equal(
        /outline:\s*2px solid var\(--ring,\s*#10b981\)\s*;/.test(focus),
        true,
        'focus must draw a real outline, not only change a colour',
    );
    assert.equal(
        /outline-offset:\s*-2px\s*;/.test(focus),
        true,
        'the ring must be inset so it stays inside the page box',
    );
});

test('the fix leaves the paper elevation shadow intact', () => {
    const focus = ruleFor('.plexiscribe-editor:focus-visible');
    assert.equal(/box-shadow\s*:/.test(focus), false,
        'focus must not replace the resting paper shadow');
    assert.equal(
        /box-shadow:\s*0 2px 16px rgb\(0, 0, 0, 0.35\)/.test(ruleFor('.plexiscribe-editor')),
        true,
    );
});
