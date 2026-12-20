// Performance regression guard for the invite entry points that
// invite-message-pipeline-linear.test.mjs does not drive: the QR payload
// capture in both scanner twins and the join field's paste/revive path.
//
// The committed guards pin normalizeInviteCode's strips (invite-edge-strip,
// invite-query-cut) and the normalizer+message-parser pipeline. Every other
// surface that accepts an attacker-controlled invite string does its own work
// before or around the normalizer, and that work has no guard:
//
//   - QR payload capture (qr-scanner.js and parts/server-join-ui.js):
//     decodeInviteText over the whole scanned payload, the
//     /\/invite\/([^\s/?#&]+)/ capture and redactInviteCodeForLog for the
//     diagnostic line, then normalizeInviteCode. The redaction regex is
//     QR-only, and the capture runs on a payload that is not length-bounded.
//   - Join field paste/revive (listeners-composer.js wires the field's
//     `input` event to reviveJoinSubmitButton, which compares the pasted
//     value against the parked dead invite through isSameInviteCode):
//     a paste of a few hundred KB normalizes twice before the field even
//     submits.
//
// The invite deep-link query path is deliberately absent: lifecycle.js
// bounds ?invite= to MAX_DEEP_LINK_VALUE_LENGTH (256) before handleInviteCode
// ever sees it, so a quadratic input cannot reach the pipeline there, and
// app-deep-link-bounds.test.mjs already pins that bound. A budget assertion
// on a 256-char input would be vacuous.
//
// The style is the one the pipeline guard established: adversarial shapes
// scaled up, a generous absolute wall-clock budget, the fastest of a few
// runs so a loaded CI box cannot flake, and an anchor assertion so a timing
// can never pass because the invite path silently stopped matching. The
// linear code finishes in tens of milliseconds; restoring the old quadratic
// normalizer regexes makes both groups fail by orders of magnitude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;

for (const id of ['server-qr-scanner-status', 'server-qr-scanner-error']) {
    const el = win.document.createElement('div');
    el.id = id;
    win.document.body.appendChild(el);
}

const { ServerQRScanner: joinUiScanner } = await import('../../src/js/modules/servers/parts/server-join-ui.js');
const { ServerQRScanner: qrScanner } = await import('../../src/js/modules/servers/qr-scanner.js');
const {
    resetDeadInviteParking,
    reviveJoinSubmitButton,
} = await import('../../src/js/modules/servers/join-button-feedback.js');

const BUDGET_MS = 2000;
const QR_RUNS = 3;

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

// Every payload carries at least one /invite/ run so the scanner takes its
// real valid-invite branch (capture, normalize, redeem) instead of the
// invalid-code branch, whose 2 s re-arm timer would outlive the measurement.
const QR_PAYLOADS = [
    // A long edge-character run glued to the code: the trailing strip's old
    // shape, reached through the capture (the run is inside the captured
    // segment because none of these characters ends the capture class).
    ['64k punctuation run', 'https://h/invite/CODE1' + '!'.repeat(64000) + 'b'],
    // The round12 query-cut repro as a raw QR payload: 40k runs, no
    // separator. The code keeps the capture non-empty; the run behind it is
    // what the normalizer walks.
    ['40k unbroken /invite/ runs', '/invite/CODE1' + '/invite/'.repeat(40000)],
    // Entity flood: decodeInviteText iterates its bounded entity passes over
    // the whole payload before the capture sees a single '&'.
    ['16k entity chain', 'https://h/invite/CODE1' + '&amp;'.repeat(16000)],
    // Typographic-quote flood ahead of the link: the capture scans past it.
    ['16k typographic quote run', 'a' + '\u2018'.repeat(16000) + 'b https://h/invite/CODE1'],
    // Many whitespace-delimited segments: the normalizer's segment walk.
    ['whitespace-delimited runs', ('/invite/CODE1 '.repeat(2000)).repeat(10)],
];

for (const [label, scanner] of [
    ['server-join-ui.js', joinUiScanner],
    ['qr-scanner.js', qrScanner],
]) {
    test(`${label}: QR payload capture stays linear on adversarial payloads`, async () => {
        const redeemed = [];
        const join = async (code) => {
            redeemed.push(code);
            return { server_id: 's9' };
        };
        win.joinServer = join;
        globalThis.joinServer = join;
        win.closeModal = () => {};
        resetDeadInviteParking();
        const realLog = console.log;
        // The diagnostic line is not the subject here; its argument (the
        // redacted payload) is still evaluated, so the redaction work stays
        // inside the measurement instead of being skipped.
        console.log = () => {};
        try {
            for (const [name, payload] of QR_PAYLOADS) {
                redeemed.length = 0;
                const ms = minElapsedMs(() => scanner.handleQRCode(payload), QR_RUNS);
                // Anchor: every timed run reached the redeem path with a
                // non-empty code, so the timing cannot pass on a no-op.
                assert.equal(redeemed.length, QR_RUNS, `${name}: every run reaches joinServer`);
                assert.ok(
                    redeemed.every((code) => typeof code === 'string' && code.length > 0),
                    `${name}: every captured code is non-empty`,
                );
                assert.ok(
                    ms < BUDGET_MS,
                    `${name}: QR capture on ${payload.length} chars took ${ms.toFixed(0)}ms (expected < ${BUDGET_MS}ms)`,
                );
            }
            // Exact-code anchor on a shape with a clean answer: the entity
            // chain must still decode to the bare code.
            redeemed.length = 0;
            scanner.handleQRCode('https://h/invite/CODE1' + '&amp;'.repeat(10));
            assert.deepEqual(redeemed, ['CODE1']);
        } finally {
            console.log = realLog;
            resetDeadInviteParking();
        }
    });
}

test('join field paste/revive stays linear on adversarial pastes', () => {
    // The paste handler compares the field value with the parked dead invite
    // through isSameInviteCode, which normalizes both sides.
    const parked = 'deadCode1';
    const pastes = [
        ['320k /invite/ runs', '/invite/'.repeat(40000)],
        ['64k punctuation run', 'https://h/invite/CODE1' + '!'.repeat(64000) + 'b'],
        ['16k typographic quote run', 'a' + '\u2018'.repeat(16000) + 'b'],
        ['16k entity chain', 'https://h/invite/CODE1' + '&amp;'.repeat(16000)],
        ['whitespace-delimited runs', ('/invite/'.repeat(2000) + ' ').repeat(20)],
    ];
    for (const [label, pasted] of pastes) {
        const button = { disabled: true, textContent: 'Invite unavailable' };
        const ms = minElapsedMs(() => reviveJoinSubmitButton(button, parked, pasted));
        // Anchor: a different invite revives the parked button, so the
        // timing really ran the comparison instead of an early return.
        assert.equal(button.disabled, false, `${label}: a different invite revives the button`);
        assert.equal(button.textContent, 'Join Server');
        assert.ok(
            ms < BUDGET_MS,
            `${label}: paste/revive on ${pasted.length} chars took ${ms.toFixed(0)}ms (expected < ${BUDGET_MS}ms)`,
        );
    }

    // Semantic anchor: the link form of the parked invite must not revive,
    // which only holds while the pasted value is actually normalized.
    const button = { disabled: true, textContent: 'Invite unavailable' };
    assert.equal(
        reviveJoinSubmitButton(button, parked, 'https://h/invite/deadCode1?ref=x'),
        false,
    );
    assert.equal(button.disabled, true, 'the same invite in link form stays parked');
});
