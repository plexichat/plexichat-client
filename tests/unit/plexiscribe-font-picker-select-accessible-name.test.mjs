// A11y regression: the Plexiscribe ribbon font picker is a dynamically created
// <select>. It carried only a `title` (a weak fallback) and no programmatic
// accessible name. It now exposes an explicit aria-label.
// Scalar/attribute source assertions only; no DOM construction or deep-diff
// (see scripts/run-node-test.mjs for why deep diffs are unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/dom.js', import.meta.url),
    'utf8',
);

/** The `createElement("select", {...})` options block for the font picker. */
function fontPickerBlock() {
    const marker = 'ribbon-font-select';
    const i = SRC.indexOf(marker);
    assert.ok(i >= 0, 'expected the font picker <select> in buildFontPicker');
    const start = SRC.lastIndexOf('createElement("select"', i);
    const end = SRC.indexOf('});', i);
    assert.ok(start >= 0 && end > i, 'expected a select options block around the font picker');
    return SRC.slice(start, end + 3);
}

test('plexiscribe font picker select exists as a ribbon font control', () => {
    const block = fontPickerBlock();
    assert.match(block, /className:\s*"ribbon-select ribbon-font-select"/);
    assert.match(block, /dataset:\s*\{\s*action:\s*"font"\s*\}/);
});

test('the font picker select has an explicit programmatic accessible name', () => {
    const block = fontPickerBlock();
    assert.match(block, /["']aria-label["']:\s*"Font"/,
        'aria-label names the <select> instead of relying only on title');
    assert.doesNotMatch(block, /["']aria-label["']:\s*"\s*"/, 'aria-label is never empty');
});

test('the existing title fallback is preserved', () => {
    const block = fontPickerBlock();
    assert.match(block, /title:\s*"Font"/, 'tooltip text remains available');
});
