// A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the "Header & footer" popover
// in src/js/plexiscribe/toolbar/popovers.js rendered its Header text / Footer
// text inputs with only the placeholder "Repeats on every printed page" as the
// accessible name. The visible caption is a plain
// <div class="plexiscribe-symbol-cat">, not a <label>, and the inputs had no
// aria-label/aria-labelledby, so assistive tech announced only the placeholder
// -- which disappears as soon as the user types. Each input now declares an
// explicit aria-label derived from its visible caption text. Scalar/source
// assertions only -- no happy-dom DOM deep-diff (see scripts/run-node-test.mjs
// for why that is unsafe here). These fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/popovers.js', import.meta.url),
    'utf8',
);

/** Body of the local field() helper inside openHeaderFooterDialog(). */
function headerFooterFieldHelper() {
    const i = SRC.indexOf('function field(labelText, value) {');
    assert.ok(i >= 0, 'expected Header & footer field helper in popovers.js');
    const j = SRC.indexOf('\n    }', i);
    assert.ok(j > i, 'field helper body must be bounded');
    return SRC.slice(i, j);
}

test('header/footer popover inputs keep their placeholder hint', () => {
    assert.match(
        headerFooterFieldHelper(),
        /input\.placeholder\s*=\s*["']Repeats on every printed page["']/,
        'the placeholder hint must remain',
    );
});

test('header/footer popover inputs declare explicit accessible names', () => {
    assert.match(
        headerFooterFieldHelper(),
        /setAttribute\(\s*["']aria-label["']\s*,\s*labelText\s*\)/,
        'the field must be named from its visible caption, not placeholder-only',
    );
});

test('no placeholder-only header/footer input remains', () => {
    assert.doesNotMatch(
        headerFooterFieldHelper(),
        /input\.placeholder\s*=\s*["']Repeats on every printed page["'];\s*\n\s*container\.appendChild\(input\)/,
        'the bare input without aria-label must not remain',
    );
});
