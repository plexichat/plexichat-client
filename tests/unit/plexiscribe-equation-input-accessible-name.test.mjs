// A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the "Insert equation" popover
// text input in src/js/plexiscribe/toolbar/popovers.js had only a placeholder
// ("e.g. x^2 + sqrt(y), frac(a,b), pi") as its accessible name. The visible
// "Insert equation" title is a plain <div>, not a <label>, and the field had
// no aria-label/aria-labelledby, so assistive tech announced only the
// placeholder -- which disappears as soon as the user types. The input now
// declares an explicit aria-label. Scalar/source assertions only -- no
// happy-dom DOM deep-diff (see scripts/run-node-test.mjs for why that is
// unsafe here). These fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/popovers.js', import.meta.url),
    'utf8',
);

function equationInputWindow() {
    const lines = SRC.split('\n');
    const i = lines.findIndex((line) =>
        /input\.placeholder\s*=\s*["']e\.g\. x\^2 \+ sqrt\(y\), frac\(a,b\), pi["']/.test(line));
    assert.ok(i >= 0, 'expected equation popover input in popovers.js');
    return lines.slice(i, i + 3).join('\n');
}

test('equation input keeps its placeholder hint', () => {
    assert.match(
        equationInputWindow(),
        /placeholder\s*=\s*["']e\.g\. x\^2 \+ sqrt\(y\), frac\(a,b\), pi["']/,
        'the placeholder hint must remain',
    );
});

test('equation input declares an explicit accessible name', () => {
    assert.match(
        equationInputWindow(),
        /setAttribute\(\s*["']aria-label["']\s*,\s*["']Equation["']\s*\)/,
        'the input must be named, not placeholder-only',
    );
});

test('no placeholder-only equation input remains', () => {
    assert.doesNotMatch(
        SRC,
        /input\.placeholder\s*=\s*["']e\.g\. x\^2 \+ sqrt\(y\), frac\(a,b\), pi["'];\s*\n\s*container\.appendChild\(input\)/,
        'the bare input without aria-label must not remain',
    );
});
