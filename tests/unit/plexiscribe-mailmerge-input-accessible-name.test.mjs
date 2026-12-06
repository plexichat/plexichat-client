// A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the "Mail merge" popover in
// src/js/plexiscribe/toolbar/popovers.js rendered its CSV/JSON data-source
// textarea with only the placeholder "Name,City..." as the accessible name.
// The visible caption is a plain <div class="plexiscribe-symbol-cat">, not a
// <label>, and the textarea had no aria-label/aria-labelledby, so assistive
// tech announced only the placeholder -- which disappears once the user types.
// The textarea now declares an explicit aria-label derived from its visible
// caption. Scalar/source assertions only -- no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here). These fail on the
// unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/popovers.js', import.meta.url),
    'utf8',
);

/** Body of the textarea construction inside openMailMergePopover(). */
function mailMergeTextareaBlock() {
    const start = SRC.indexOf('export function openMailMergePopover');
    assert.ok(start >= 0, 'expected Mail merge popover in popovers.js');
    const i = SRC.indexOf('var textarea = document.createElement("textarea");', start);
    assert.ok(i >= 0, 'expected mail-merge textarea in popovers.js');
    const endToken = 'container.appendChild(textarea);';
    const j = SRC.indexOf(endToken, i);
    assert.ok(j > i, 'mail-merge textarea block must be bounded');
    return SRC.slice(i, j + endToken.length);
}

test('mail merge textarea keeps its placeholder hint', () => {
    assert.match(
        mailMergeTextareaBlock(),
        /textarea\.placeholder\s*=\s*["']Name,City/,
        'the placeholder hint must remain',
    );
});

test('mail merge textarea declares an explicit accessible name', () => {
    assert.match(
        mailMergeTextareaBlock(),
        /setAttribute\(\s*["']aria-label["']\s*,\s*label\.textContent\s*\)/,
        'the textarea must be named from its visible caption, not placeholder-only',
    );
});

test('no placeholder-only mail merge textarea remains', () => {
    assert.doesNotMatch(
        mailMergeTextareaBlock(),
        /textarea\.placeholder\s*=\s*["']Name,City[^;]*;\s*\n\s*container\.appendChild\(textarea\)/,
        'the bare textarea without aria-label must not remain',
    );
});
