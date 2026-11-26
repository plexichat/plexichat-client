// Regression: createErrorState() renders an optional <details>/<summary>
// "Error details" disclosure whose <pre> was populated only at construction.
// state.update(nextError) refreshed the alert message and preserved context
// but left the disclosure showing the *previous* error's stack, so a
// screen-reader user expanding the summary read stale details. The details
// text is now derived by a shared helper used at render time and in update().
//
// Scalar/source assertions only: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/ui/error-state.js', import.meta.url), 'utf8');

test('disclosure structure is preserved', () => {
    assert.ok(SRC.includes("document.createElement('details')"), 'details element still rendered');
    assert.ok(SRC.includes("summary.textContent = 'Error details'"), 'summary label preserved');
    assert.ok(SRC.includes("document.createElement('pre')"), 'details <pre> still rendered');
});

test('details text comes from a shared helper used at render time', () => {
    assert.match(SRC, /function errorDetailsText\(error\)/, 'shared errorDetailsText helper exists');
    assert.ok(
        SRC.includes("(error && (error.stack || error.message)) || String(error ?? 'No details available')"),
        'helper keeps the original stack/message fallback',
    );
    assert.ok(SRC.includes('pre.textContent = errorDetailsText(error);'),
        'initial render derives the disclosure text from the helper');
});

test('update() refreshes the disclosure so it cannot go stale', () => {
    const m = SRC.match(/root\.update = \(nextError, nextMessage\) => \{([\s\S]*?)\n    \};/);
    assert.ok(m, 'expected root.update implementation');
    const body = m[1];
    assert.ok(body.includes('currentError = nextError'), 'preserved context still updates');
    assert.ok(body.includes('messageEl.textContent'), 'alert message still updates');
    assert.ok(body.includes('detailsPre.textContent = errorDetailsText(nextError)'),
        'the disclosure <pre> is refreshed from the new error');
});

test('the disclosure <pre> node is retained for later updates', () => {
    assert.ok(SRC.includes('let detailsPre = null'), 'retained <pre> reference is declared');
    assert.ok(SRC.includes('detailsPre = pre'), 'created <pre> is captured for update()');
});
