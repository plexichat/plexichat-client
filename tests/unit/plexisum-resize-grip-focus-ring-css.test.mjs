/**
 * UI-106: PlexiSum column/row resize grips are focusable custom controls
 * (styled spans with role="separator" and tabindex=0 from labelResizeGrip).
 * The committed stylesheet gave both grips a token-backed pointer hover tint
 * but had no `:focus-visible` rule for either one, so the keyboard state had
 * no design-consistent indicator beyond the generic reset outline. Verify the
 * fix with string/scalar assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8');
const reset = readFileSync(new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const gripJs = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/resize-keyboard.js', import.meta.url), 'utf8');
const gridJs = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in stylesheet`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('resize grips are keyboard-focusable custom controls', () => {
    assert.match(gripJs, /tabindex:\s*'0'/, 'labelResizeGrip gives each grip a tab stop');
    assert.match(gridJs, /setAttribute\('role',\s*'separator'\)/, 'grips expose the separator widget role');
});

test('both grips keep their token-backed pointer hover cue', () => {
    const hover = ruleFor(css, '.plexisum-col-resize-grip:hover,\n.plexisum-row-resize-grip:hover');
    assert.match(hover, /background:\s*color-mix\(\s*in srgb,\s*var\(--primary,[^)]*\)\s*45%,\s*transparent\s*\)/);
});

test('both grips gain a token-backed focus-visible indicator', () => {
    const block = ruleFor(css, '.plexisum-col-resize-grip:focus-visible,\n.plexisum-row-resize-grip:focus-visible');
    assert.match(block, /background:\s*color-mix\(/, 'mirror the hover fill on keyboard focus');
    assert.match(block, /outline:\s*2px solid var\(--ring\b/, 'use the shared focus-ring token');
    assert.match(block, /outline-offset:\s*-2px\s*;/, 'inset ring preserves the 7px handle geometry');
    assert.doesNotMatch(block, /outline:\s*none/, 'must not suppress the keyboard ring');
});

test('forced-colors CanvasText outline from the reset still applies', () => {
    const fc = reset.slice(reset.indexOf('@media (forced-colors: active)'));
    assert.match(fc, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/);
});
