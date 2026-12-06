// A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the whiteboard note popup's
// comment textarea in src/js/whiteboard/minimap-notes.js had only a placeholder
// ("Comment on the board...") as its accessible name. A placeholder disappears
// as soon as the user types and is ignored by several screen readers, leaving
// the field effectively unlabelled. The textarea now declares an explicit
// aria-label. Scalar/source assertions only -- no happy-dom DOM deep-diff
// (see scripts/run-node-test.mjs for why that is unsafe here). These fail on
// the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/whiteboard/minimap-notes.js', import.meta.url), 'utf8');

function noteTextareaWindow() {
    const lines = SRC.split('\n');
    const i = lines.findIndex((line) => /textarea\.placeholder\s*=\s*["']Comment on the board\.\.\.["']/.test(line));
    assert.ok(i >= 0, 'expected note popup comment textarea in minimap-notes.js');
    return lines.slice(i, i + 5).join('\n');
}

test('note comment textarea keeps its placeholder hint', () => {
    assert.match(
        noteTextareaWindow(),
        /placeholder\s*=\s*["']Comment on the board\.\.\.["']/,
        'the placeholder hint must remain',
    );
});

test('note comment textarea declares an explicit accessible name', () => {
    assert.match(
        noteTextareaWindow(),
        /setAttribute\(\s*["']aria-label["']\s*,\s*["']Comment on the board["']\s*\)/,
        'the textarea must be named, not placeholder-only',
    );
});

test('no placeholder-only note comment textarea remains', () => {
    assert.doesNotMatch(
        SRC,
        /textarea\.placeholder\s*=\s*["']Comment on the board\.\.\.["'];\s*\n\s*textarea\.value/,
        'the bare textarea without aria-label must not remain',
    );
});
