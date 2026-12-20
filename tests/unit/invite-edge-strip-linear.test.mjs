// Performance regression: the trailing edge strip in normalizeInviteCode
// used to be an anchored character-class regex, /[edge chars]+$/. At every
// position inside a long run it consumed the rest of the run, failed the end
// anchor and backtracked one character at a time, so a value like
// 'a' + '!' * 16k + 'b' took ~0.6 s and 'a' + '\u2018' * 8k + 'b' ~1 s
// (min of 5 runs after a forced GC; the growth was quadratic, so a 320 KB
// paste would take hours). The join modal, deep links, the QR payload
// normalization and every in-message invite URL token run this normalizer,
// so a hostile paste could pin the main thread. The strip is now one
// backward scan over the same set.
//
// The first test pins the strip semantics (the rest of normalization is
// covered by the other invite-* suites); the second keeps a generous
// absolute bound that the old quadratic code blew by ~5x even on an
// unloaded box.
import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeInviteCode } from '../../src/js/modules/servers/join-button-feedback.js';

function elapsedMs(fn) {
    const start = performance.now();
    fn();
    return performance.now() - start;
}

test('the trailing edge strip removes one combined run and nothing else', () => {
    const cases = [
        // Sentence punctuation, slash and wrappers at the end.
        ['CODE1!!!', 'CODE1'],
        ['CODE1.,/', 'CODE1'],
        ['(CODE1)', 'CODE1'],
        ['https://h/invite/CODE1...', 'CODE1'],
        // Typographic quotes and invisible format characters ride along.
        ['\u201cCODE1\u201d', 'CODE1'],
        ['\u200bCODE1\u200b', 'CODE1'],
        // The query cut runs first, so its tail never reaches the strip.
        ['/invite/CODE1?x=!!!', 'CODE1'],
        // Trailing whitespace is cut before the strip (the sentence is gone).
        ['CODE1.,/ ', 'CODE1'],
        // A run of only edge characters strips to nothing.
        ['!!!', ''],
        // End-anchored: an internal run is untouched.
        ['a!!!b', 'a!!!b'],
        ['CO!DE', 'CO!DE'],
        // The leading strip still applies to the same set.
        ['!!!CODE1', 'CODE1'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('normalizeInviteCode stays linear on huge trailing edge runs', () => {
    // Warm up the JIT so the first measurement is not the compile pass.
    normalizeInviteCode('a!' + '!'.repeat(100) + 'b');

    const pastes = [
        // The round12 repro shape: a long punctuation run that is not at the
        // end, so the old regex backtracked through it from every position.
        ['punctuation run', 'a' + '!'.repeat(64000) + 'b'],
        // The same shape with the typographic quote that measured slowest.
        ['typographic run', 'a' + '\u2018'.repeat(16000) + 'b'],
        // A backslash run (markdown escape char) rides the same set.
        ['backslash run', 'a' + '\\'.repeat(128000) + 'b'],
        // An invite path in front must not change the bound.
        ['invite + run', 'https://h/invite/CODE1' + '!'.repeat(64000) + 'b'],
    ];
    for (const [label, input] of pastes) {
        const ms = elapsedMs(() => normalizeInviteCode(input));
        assert.ok(
            ms < 2000,
            `${label}: normalizeInviteCode on ${input.length} chars took ${ms.toFixed(0)}ms (expected < 2000ms)`,
        );
    }
});
