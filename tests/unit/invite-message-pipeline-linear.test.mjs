// Performance regression guard for the whole invite pipeline: the shared
// normalizer, and the message parser that runs every in-message invite URL
// token through it.
//
// The two invite-*-linear suites pin normalizeInviteCode's own strips; this
// suite guards the pipeline end to end, because the parser's own work around
// the normalizer (the greedy URL token, decodeInviteText, the per-token
// placeholder render and final scrub) can go quadratic even while the
// normalizer stays linear, and a normalizer regression only reaches users
// through this path. The inputs are the round12 adversarial shapes scaled
// up; the bounds are deliberately generous absolute budgets. The linear code
// finishes in tens of milliseconds, while the old quadratic code took
// seconds to hours, so a loaded CI box cannot flake but a reintroduced
// quadratic scan still fails by orders of magnitude.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser-shaped globals: message-parser assigns window.MessageParser
// at import time and guards the rest behind typeof checks (same shape as
// message-parser-regex-hoist-perf.test.mjs).
globalThis.window = globalThis.window || {};
globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
globalThis.window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
globalThis.window.EmojiPicker = globalThis.EmojiPicker;

const { normalizeInviteCode } = await import('../../src/js/modules/servers/join-button-feedback.js');
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

// Timers scheduled during a render (secure-media polls and invite embed
// probes) must not outlive the measurement or touch a DOM this suite never
// builds.
MessageParser.loadSecureMedia = () => {};
MessageParser.autoRenderInviteEmbed = () => {};

const BUDGET_MS = 2000;

// Fastest of a few runs: a one-off scheduler hiccup cannot fail the bound,
// while a quadratic scan is too slow in every run to hide.
function minElapsedMs(fn, runs = 3) {
    let best = Infinity;
    for (let i = 0; i < runs; i += 1) {
        const start = performance.now();
        fn();
        best = Math.min(best, performance.now() - start);
    }
    return best;
}

// The shapes that made the old regexes quadratic: one long edge-character
// run with a non-edge tail, and many /invite/ runs with no separator.
const ADVERSARIAL_PASTES = [
    ['64k punctuation run', 'https://h/invite/CODE1' + '!'.repeat(64000) + 'b'],
    ['40k unbroken /invite/ runs', '/invite/'.repeat(40000)],
    ['16k typographic quote run', 'a' + '\u2018'.repeat(16000) + 'b'],
    ['whitespace-delimited runs', ('/invite/'.repeat(2000) + ' ').repeat(20)],
];

test('normalizeInviteCode stays linear on adversarial pastes', () => {
    // Warm up the JIT so the first measurement is not the compile pass.
    normalizeInviteCode('/invite/'.repeat(100));
    for (const [label, input] of ADVERSARIAL_PASTES) {
        const ms = minElapsedMs(() => normalizeInviteCode(input));
        assert.ok(
            ms < BUDGET_MS,
            `${label}: normalizeInviteCode on ${input.length} chars took ${ms.toFixed(0)}ms (expected < ${BUDGET_MS}ms)`,
        );
    }
});

test('renderMessageContent stays linear on adversarial invite messages', () => {
    // Many complete invite links: every URL token runs the decoded view and
    // the normalizer, then renders an embed placeholder. The placeholder
    // count anchors the timing to real invite work instead of a path that
    // silently stopped matching.
    const linkCount = 2000;
    const manyLinks = 'https://h/invite/CODE1! '.repeat(linkCount);
    let html = '';
    const manyLinksMs = minElapsedMs(() => {
        html = MessageParser.renderMessageContent(manyLinks);
    }, 2);
    assert.equal(
        html.split('invite-embed-placeholder').length - 1,
        linkCount,
        'every adversarial invite link reaches the embed path',
    );
    assert.ok(
        manyLinksMs < BUDGET_MS,
        `${linkCount} invite links: renderMessageContent on ${manyLinks.length} chars took ${manyLinksMs.toFixed(0)}ms (expected < ${BUDGET_MS}ms)`,
    );

    // One huge URL token per shape: the parser hands the whole token to the
    // normalizer, so a regression in either layer shows up here.
    const longTokens = [
        ['one 64k punctuation run', 'https://h/invite/CODE1' + '!'.repeat(64000) + 'b'],
        ['one 320k unbroken /invite/ run', 'https://h/invite/' + '/invite/'.repeat(40000)],
        ['whitespace-delimited runs', ('https://h/invite/CODE1 ' + '/invite/'.repeat(2000) + ' ').repeat(10)],
    ];
    for (const [label, input] of longTokens) {
        const ms = minElapsedMs(() => MessageParser.renderMessageContent(input), 2);
        assert.ok(
            ms < BUDGET_MS,
            `${label}: renderMessageContent on ${input.length} chars took ${ms.toFixed(0)}ms (expected < ${BUDGET_MS}ms)`,
        );
    }
});
