// UX regression: normalizeInviteCode's /invite/ prefix match was greedy and
// unanchored, so a payload holding more than one invite was decided by the
// LAST link on the line while every other surface took the first: the QR
// capture's /\/invite\/([^\s/?#]+)/ and the message parser's per-URL-token
// embed both treat the first link as its own invite. The same match also
// started on whichever line held the link, so "Join here:\nhttps://.../
// invite/CODE1" normalized to "Join" -- the first word of the prose -- and
// the join modal / deep link probed and redeemed that as a code. The match
// is now anchored at ^, crosses newlines and takes the first run that
// carries a code, so a multi-link paste and a prose-then-link paste both
// resolve to the first real invite.
//
// The rest of the multi-invite ambiguity is asserted here as already
// decided: a code in both the fragment and the query loses to the path run
// (the [?#] cut runs first); uppercase/lowercase forms are distinct codes
// (the backend persists one digest per exact code, so CODE1 and code1 are
// different invites and only the first occurrence is used); and a parked
// code is matched exactly, never by prefix, so a valid1 park neither hides
// valid1extra nor vice versa. Scalar/stub assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;

const {
    isDeadInviteParked,
    isSameInviteCode,
    normalizeInviteCode,
    parkDeadInvite,
    resetDeadInviteParking,
} = await import('../../src/js/modules/servers/join-button-feedback.js');
const { handleInviteCode } = await import('../../src/js/modules/servers/server-actions.js');

test('the first invite in a multi-link paste wins on every form', () => {
    const cases = [
        // Several links in one line: first, not last.
        ['https://plexichat.app/invite/CODE1 https://plexichat.app/invite/CODE2', 'CODE1'],
        ['https://plexichat.app/invite/CODE1 and https://plexichat.app/invite/CODE2', 'CODE1'],
        ['join https://plexichat.app/invite/CODE1 or https://plexichat.app/invite/CODE2', 'CODE1'],
        ['https://plexichat.app/invite/CODE1, https://plexichat.app/invite/CODE2.', 'CODE1'],
        // A newline separator must not flip the winner.
        ['https://plexichat.app/invite/CODE1\nhttps://plexichat.app/invite/CODE2', 'CODE1'],
        // Prose on an earlier line is not a code: the match crosses lines.
        ['Join here:\nhttps://plexichat.app/invite/CODE1', 'CODE1'],
        ['join us\nhttps://plexichat.app/invite/CODE1', 'CODE1'],
        ['line1\nline2 https://plexichat.app/invite/CODE1', 'CODE1'],
        // An empty first run is skipped like the QR capture's + quantifier.
        ['https://plexichat.app/invite/ https://plexichat.app/invite/CODE1', 'CODE1'],
        // A run with no code at all is not an invite.
        ['https://plexichat.app/invite/', ''],
        // Fragment and query both carrying an invite: the path run wins,
        // in either order.
        ['https://plexichat.app/invite/CODE1?ref=1#/invite/CODE2', 'CODE1'],
        ['https://plexichat.app/invite/CODE1#/invite/CODE2?ref=1', 'CODE1'],
        ['https://plexichat.app/invite/CODE1#frag?/invite/CODE2', 'CODE1'],
        ['https://plexichat.app/page?next=/invite/CODE1#/invite/CODE2', 'CODE1'],
        ['https://plexichat.app/page#/invite/CODE1?next=/invite/CODE2', 'CODE1'],
        // Case variants are two different invites: the first link wins and
        // its case is preserved (never folded).
        ['https://plexichat.app/invite/CODE1 https://plexichat.app/invite/code1', 'CODE1'],
        ['https://plexichat.app/invite/code1 https://plexichat.app/invite/CODE1', 'code1'],
        // A valid code next to an invalid longer one: the longer segment is
        // not truncated into the valid code, and the first link wins.
        ['https://plexichat.app/invite/valid1 https://plexichat.app/invite/valid1extra', 'valid1'],
        ['https://plexichat.app/invite/valid1-invalidlonger', 'valid1-invalidlonger'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('case variants and longer codes never share a dead-invite park', () => {
    resetDeadInviteParking();
    try {
        parkDeadInvite('CODE1', 'This invite has expired.');
        assert.equal(isDeadInviteParked('CODE1'), true);
        assert.equal(isDeadInviteParked('https://plexichat.app/invite/CODE1'), true);
        // Case-sensitive: code1 is a different invite.
        assert.equal(isDeadInviteParked('code1'), false);
        assert.equal(isSameInviteCode('CODE1', 'code1'), false);

        parkDeadInvite('valid1', 'This invite has expired.');
        // Exact match only: the longer code is not the parked prefix.
        assert.equal(isDeadInviteParked('valid1extra'), false);
        assert.equal(isDeadInviteParked('https://plexichat.app/invite/valid1extra'), false);
        // ...and a paste whose first invite is the parked one hits it.
        assert.equal(
            isDeadInviteParked('https://plexichat.app/invite/valid1 https://plexichat.app/invite/valid1extra'),
            true,
        );
    } finally {
        resetDeadInviteParking();
    }
});

test('a deep link with two invites probes and redeems the first one', async () => {
    const probes = [];
    const redeems = [];
    globalThis.PlexiAPI = {
        getInvite: async (code) => {
            probes.push(code);
            return { server_id: 's9', server_name: 'Team' };
        },
    };
    globalThis.confirm = () => true;
    win.confirm = globalThis.confirm;
    win.joinServer = async (code) => { redeems.push(code); return { server_id: 's9' }; };
    win.showToast = () => {};
    resetDeadInviteParking();
    try {
        await handleInviteCode('https://plexichat.example/invite/CODE1 https://plexichat.example/invite/CODE2');
        assert.deepEqual(probes, ['CODE1'], 'the first link is probed');
        assert.deepEqual(redeems, ['CODE1'], 'the first link is redeemed');

        // Prose on a previous line must not become the code.
        await handleInviteCode('Join here:\nhttps://plexichat.example/invite/CODE3');
        assert.deepEqual(probes, ['CODE1', 'CODE3'], 'multiline prose is not probed as a code');
        assert.deepEqual(redeems, ['CODE1', 'CODE3'], 'multiline prose is not redeemed as a code');
    } finally {
        resetDeadInviteParking();
    }
});
