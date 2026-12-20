// Performance regression: the query/fragment/parameter cut in
// normalizeInviteCode used to be one backtracking regex,
// /(\/invite\/[^\s?#&]*)[?#&][\s\S]*$/. From every /invite/ start it
// re-scanned the whole non-separator run looking for a [?#&], so a paste of
// many /invite/ runs with no separator was quadratic: measured ~39 s for 40k
// runs (~320 KB, round12 probe), and every join-modal paste, deep link and
// in-message URL token runs this normalizer. The cut is now a linear scan
// (indexOf to the next /invite/, one stop-character scan per
// whitespace-delimited segment), ~1 ms on the same paste.
//
// The first test pins the cut semantics the linear scan must preserve (the
// rest of normalization is covered by the other invite-* suites); the second
// keeps a generous absolute bound that the old quadratic code blew by ~20x
// even on an unloaded box.
import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeInviteCode } from '../../src/js/modules/servers/join-button-feedback.js';

function elapsedMs(fn) {
    const start = performance.now();
    fn();
    return performance.now() - start;
}

test('the query/fragment cut ends the first /invite/ run at a separator', () => {
    const cases = [
        // The path run wins over a code that only exists in the query or fragment.
        ['https://h/invite/CODE1?next=/invite/CODE2', 'CODE1'],
        ['https://h/invite/CODE1#/invite/CODE2', 'CODE1'],
        ['https://h/invite/CODE1&ref=/invite/CODE2', 'CODE1'],
        // A separator before the /invite/ is not a cut point: a query-carried
        // invite target still reads.
        ['https://h/page?next=/invite/CODE1', 'CODE1'],
        ['?x /invite/CODE1', 'CODE1'],
        // Whitespace ends the run, so a '?' after it belongs to another token.
        ['/invite/CODE1 and?more', 'CODE1'],
        ['/invite/a b?c', 'a'],
        // An empty run still cuts: the separator directly follows /invite/.
        ['/invite/?next=CODE2', ''],
        // No separator at all: the value is left for the later stages.
        ['/invite/CODE1', 'CODE1'],
        // The first run carrying a separator decides, not the last one.
        ['x /invite/CODE1?y /invite/CODE2?z', 'CODE1'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('normalizeInviteCode stays linear on huge pastes of /invite/ runs', () => {
    // Warm up the JIT so the first measurement is not the compile pass.
    normalizeInviteCode('/invite/'.repeat(100));

    const pastes = [
        // The round12 repro: 40k runs, no separator (~320 KB). The quadratic
        // regex took ~39 s; the linear scan is a few ms.
        ['one unbroken run', '/invite/'.repeat(40000)],
        // Many segments: a scan that retried from every run inside a segment
        // would be quadratic here too.
        ['whitespace-delimited runs', ('/invite/'.repeat(2000) + ' ').repeat(20)],
        // The prefixed form measured at ~11 s for 20k runs before the fix.
        ['prefixed runs', 'a/invite/'.repeat(20000)],
    ];
    for (const [label, input] of pastes) {
        const ms = elapsedMs(() => normalizeInviteCode(input));
        assert.ok(
            ms < 2000,
            `${label}: normalizeInviteCode on ${input.length} chars took ${ms.toFixed(0)}ms (expected < 2000ms)`,
        );
    }
});
