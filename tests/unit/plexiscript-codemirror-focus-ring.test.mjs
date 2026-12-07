/**
 * WCAG 2.4.7 / 1.4.11 regression for the two PlexiScript CodeMirror editors.
 *
 * CodeMirror sets `outline: none` on `.cm-content` (the element that actually
 * receives focus) and supplies a default `1px dotted` outline on the `.cm-editor`
 * host via `&.cm-focused`. Both local themes overrode that host rule with a bare
 * `outline: 'none'`, leaving the primary editor and the split-view secondary
 * editor with no visible keyboard focus indicator at all.
 *
 * The fix replaces the bare removal with a theme-aware 2px inset outline, which
 * survives the overflow-hidden editor shell and is a real outline (so it also
 * works in forced-colors mode). Tests read the theme sources as text and assert
 * scalar/boolean facts only - no happy-dom, no DOM-node deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const files = [
    '../../src/js/plexiscript/editor.js',
    '../../src/js/plexiscript/split-view-ui.js',
];

/** Object literal body of the `'&.cm-focused': { ... }` theme entry. */
function focusedBlock(source, label) {
    const needle = "'&.cm-focused': {";
    const at = source.indexOf(needle);
    assert.notEqual(at, -1, `${label}: no &.cm-focused theme entry`);
    const open = at + needle.length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`${label}: unbalanced &.cm-focused block`);
}

for (const file of files) {
    const label = file.split('/').pop();
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');

    test(`${label}: focused editor keeps a visible ring`, () => {
        const block = focusedBlock(source, label);
        assert.equal(
            /outline:\s*'none'/.test(block),
            false,
            'the bare outline removal must be replaced by a visible ring',
        );
        assert.equal(
            /outline:\s*'2px solid var\(--ring, var\(--accent, #6366f1\)\)'/.test(block),
            true,
            'focus uses the theme-aware --ring token',
        );
    });

    test(`${label}: focus ring is inset so the shell cannot clip it`, () => {
        assert.equal(
            /outlineOffset:\s*'-2px'/.test(focusedBlock(source, label)),
            true,
        );
    });
}
