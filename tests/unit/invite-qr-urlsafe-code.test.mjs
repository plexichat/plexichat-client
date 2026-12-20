// Regression: both QR scanner twins extracted the invite code with an
// alphanumeric-only capture (/invite/([a-zA-Z0-9]+)/), bypassing the
// normalizeInviteCode routing every joinServer/handleInviteCode twin now
// uses. Real invite codes are minted with secrets.token_urlsafe (backend
// generate_invite_code), whose charset is [A-Za-z0-9_-] -- roughly half of
// all codes contain '-' or '_', so a scan truncated the code at the first
// such character and redeemed a prefix that never existed (a spurious
// refusal plus a spent guess-budget charge). The capture must take the
// full urlsafe segment; sentence punctuation after it ('.', ')', '?')
// still terminates the capture. Scalar/stub assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [] };
win.AppState = globalThis.AppState;

for (const id of ['server-qr-scanner-status', 'server-qr-scanner-error']) {
    const el = win.document.createElement('div');
    el.id = id;
    win.document.body.appendChild(el);
}

const { ServerQRScanner: scannerFromJoinUi } = await import(
    '../../src/js/modules/servers/parts/server-join-ui.js',
);
const { ServerQRScanner: scannerFromQrScanner } = await import(
    '../../src/js/modules/servers/qr-scanner.js',
);
const {
    normalizeInviteCode,
    parkDeadInvite,
    resetDeadInviteParking,
} = await import('../../src/js/modules/servers/join-button-feedback.js');

// token_urlsafe-shaped codes: '-' and '_' inside the segment, alnum tail.
const URLSAFE_CODE = 'Ab3-xYz_9QwErTy1UiOpA';
const PAYLOADS = [
    [`https://chat.example/invite/${URLSAFE_CODE}`, URLSAFE_CODE],
    [`https://chat.example/invite/${URLSAFE_CODE}?ref=qr`, URLSAFE_CODE],
    [`https://chat.example/invite/${URLSAFE_CODE}.`, URLSAFE_CODE],
    [`https://chat.example/invite/${URLSAFE_CODE})`, URLSAFE_CODE],
    ['https://chat.example/invite/plainCODE123', 'plainCODE123'],
    // Invisible format chars (soft-break ZWSP / bidi marks copied with
    // the payload) truncated the old capture at the first such char --
    // or matched nothing on a leading one -- instead of redeeming the
    // whole code; the Cf category is stripped and the segment routed
    // through normalizeInviteCode like every other surface.
    [`https://chat.example/invite/Ab3-xYz_\u200b9QwErTy1UiOpA`, URLSAFE_CODE],
    [`https://chat.example/invite/\u200e${URLSAFE_CODE}\u200f`, URLSAFE_CODE],
    [`https://chat.example/invite/${URLSAFE_CODE}\u2064`, URLSAFE_CODE],
    // A payload carrying the link in a sentence: the QR capture already
    // stopped at the space, and the join modal / deep link must agree.
    [`https://chat.example/invite/${URLSAFE_CODE} and join us`, URLSAFE_CODE],
    // ...including punctuation glued to the code before the sentence: the
    // capture stops at the space with the comma attached, so the trailing
    // edge strip must run on the whitespace-delimited segment.
    [`https://chat.example/invite/${URLSAFE_CODE}, and join us`, URLSAFE_CODE],
    // ...and prose before the code: the capture takes the first /invite/,
    // so normalizeInviteCode must not prefer a /invite/ target the query
    // carries.
    [`https://chat.example/invite/${URLSAFE_CODE}?next=/invite/OTHERcode`, URLSAFE_CODE],
    // Escaped payloads: the capture used to run on the raw string, so the
    // shared decoded view the join modal / deep link / message parser read
    // never reached the scanner. An encoded slash after /invite/ broke the
    // literal match, an encoded "#" truncated the capture at the entity's
    // own marker ("CO&#8203;DE" became "CO&"), and a query separator that
    // arrived as "&amp;" stayed glued to the code ("CODE&amp;ref=x" was
    // redeemed as "CODE&ref=x"). Every form below must read the same code
    // as normalizeInviteCode(payload) -- the assertion the loop already
    // makes for each entry.
    [`https://chat.example/invite&#x2F;${URLSAFE_CODE}`, URLSAFE_CODE],
    [`https://chat.example&#x2F;invite&#x2F;${URLSAFE_CODE}`, URLSAFE_CODE],
    [`https://chat.example/invite/CO&#8203;DE1234`, 'CODE1234'],
    [`https://chat.example/invite/${URLSAFE_CODE}&amp;ref=x`, URLSAFE_CODE],
    [`https://chat.example/invite/${URLSAFE_CODE}&#63;ref=x`, URLSAFE_CODE],
    [`https://chat.example/invite/${URLSAFE_CODE}&#35;frag`, URLSAFE_CODE],
    // A chain nested one level deeper than the scanner's own escape layer.
    [`https://chat.example/invite/${URLSAFE_CODE}&amp;amp;ref=x`, URLSAFE_CODE],
    // Markdown-source paste: escaped slashes, no literal /invite/ at all.
    [`https:\\/\\/chat.example\\/invite\\/${URLSAFE_CODE}`, URLSAFE_CODE],
];

function tick(ms = 25) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

for (const [label, scanner] of [
    ['server-join-ui.js', scannerFromJoinUi],
    ['qr-scanner.js', scannerFromQrScanner],
]) {
    test(`${label}: a scanned urlsafe invite code reaches joinServer whole`, async () => {
        const redeemed = [];
        const join = async (code) => { redeemed.push(code); return { server_id: 's9' }; };
        win.joinServer = join;
        globalThis.joinServer = join;
        win.closeModal = () => {};
        resetDeadInviteParking();
        try {
            for (const [payload, expected] of PAYLOADS) {
                redeemed.length = 0;
                scanner.handleQRCode(payload);
                await tick();
                assert.deepEqual(redeemed, [expected],
                    `scan of ${JSON.stringify(payload)} redeems the full code`);
                // Cross-surface parity: the code a scan redeems is exactly
                // what the join modal / deep link normalize the same
                // payload to -- including a prose suffix, where the code
                // must end at the whitespace.
                assert.equal(normalizeInviteCode(payload), expected,
                    `normalizeInviteCode agrees with the scan for ${JSON.stringify(payload)}`);
            }
        } finally {
            resetDeadInviteParking();
        }
    });

    test(`${label}: a parked urlsafe invite is not re-redeemed on scan`, async () => {
        let calls = 0;
        const join = async () => { calls += 1; return { server_id: 's9' }; };
        win.joinServer = join;
        globalThis.joinServer = join;
        win.closeModal = () => {};
        resetDeadInviteParking();
        try {
            parkDeadInvite(URLSAFE_CODE, 'This invite has expired.');
            scanner.handleQRCode(`https://chat.example/invite/${URLSAFE_CODE}`);
            await tick();
            assert.equal(calls, 0, 'parked scan spends no redeem attempt');
        } finally {
            resetDeadInviteParking();
        }
    });

    test(`${label}: an escaped payload never logs its capability code`, async () => {
        // The scanner logs a diagnostic line for every scan. The code is a
        // capability, so the redactor must see it: on the raw string an
        // escaped URL hid it (the mask stopped at the entity's own '&'/'#')
        // and the whole code was echoed to the console. Decoding first is
        // what makes the mask complete.
        const logged = [];
        const originalLog = console.log;
        console.log = (...args) => { logged.push(args.map(String).join(' ')); };
        win.joinServer = async () => ({ server_id: 's9' });
        globalThis.joinServer = win.joinServer;
        win.closeModal = () => {};
        try {
            scanner.handleQRCode(`https://chat.example/invite&#x2F;${URLSAFE_CODE}`);
            await tick();
            const line = logged.join('\n');
            assert.notEqual(line, '', 'the scanner still logs one diagnostic line');
            assert.equal(line.includes(URLSAFE_CODE), false,
                `escaped capability code leaked into the log: ${line}`);
        } finally {
            console.log = originalLog;
        }
    });
}
