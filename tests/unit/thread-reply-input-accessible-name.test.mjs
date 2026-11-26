// A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the thread reply composer in
// src/js/features/thread.js had only a placeholder ("Reply in thread…") as its
// accessible name. A placeholder disappears as soon as the user types and is
// ignored by several screen readers. The input now declares an explicit
// aria-label. Scalar/source assertions only -- no happy-dom DOM deep-diff
// (see scripts/run-node-test.mjs for why that is unsafe here). These fail on
// the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/features/thread.js', import.meta.url), 'utf8');

function replyInputTag() {
    const m = SRC.match(/<input\b[^>]*\bid="thread-input"[^>]*>/i);
    assert.ok(m, 'expected #thread-input in src/js/features/thread.js');
    return m[0];
}

test('thread reply input keeps its placeholder hint', () => {
    assert.match(replyInputTag(), /placeholder="Reply in thread…"/,
        'the placeholder hint must remain');
});

test('thread reply input declares an explicit accessible name', () => {
    assert.match(replyInputTag(), /aria-label="[^"]*\S[^"]*"/i,
        'the composer must be named, not placeholder-only');
});

test('no placeholder-only thread reply input remains', () => {
    assert.doesNotMatch(
        SRC,
        /<input id="thread-input" class="form-input" placeholder="Reply in thread…" autocomplete="off">/,
        'the bare input without aria-label must not remain',
    );
});
