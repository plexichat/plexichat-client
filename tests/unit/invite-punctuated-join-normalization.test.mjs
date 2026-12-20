// UX regression: the punctuated-link fix (aba89c52) cleaned the bare-link
// preview and the dead-invite registry key, but two gaps remained.
// (1) Its strip was two passes -- punctuation first, slash second -- so an
// interleaved trailing form (".../invite/CODE1234./", ".../CODE1234)/")
// stranded the punctuation behind the slash, and markdown wrappers beyond
// sentence punctuation (backtick code spans, **emphasis**, <autolinks>)
// were never stripped at all. (2) normalizeInviteCode claimed to return
// "the code joinServer() would send", yet every joinServer/handleInviteCode
// twin still did its own bare /invite/ prefix strip, so a punctuated or
// query-carrying code pasted into the join field (or arriving as a deep
// link) was probed/redeemed verbatim and refused as a code that never
// existed. All twins now route through normalizeInviteCode, whose single
// combined trailing pass (and leading-wrapper strip) keys every surface
// to the bare code. Scalar/stub assertions only -- no DOM deep-diff.
//
// Recheck after the underscore fix: the leading class still omitted the
// trailing class's sentence punctuation and slash, the trailing class
// omitted the leading openers, and neither run included whitespace -- so
// ".CODE1.", "/CODE1/", "CODE1<", "(.CODE1.)" and '" CODE1 "' keyed to a
// punctuated nonexistent code and bypassed the bare code's dead-invite
// park. Both edges now strip one shared class (whitespace included);
// internal '-'/'_' of a token_urlsafe code are untouched.
//
// Recheck2: the shared class still held only ASCII quotes and \s, so a
// typographic-quoted code ("\u201cCODE1\u201d" from a word processor) or a
// zero-width-wrapped one ("\u200bCODE1\u200b" copied off a web page) keyed
// to a quoted/invisible nonexistent code and bypassed the bare park;
// in a message the bare-link extractor probed "CODE1234\u201d" verbatim
// and no preview rendered. Both edges now also strip those wrappers.
//
// Recheck3: the enumerated zero-width run (\u200b-\u200d\u2060) still
// missed the rest of the invisible format family -- bidi marks and
// controls (\u200e\u200f\u202a-\u202e\u2066-\u206f, routinely inserted
// around URLs by browsers/word processors), invisible operators and
// the soft hyphen -- and any format char inserted *inside* the code
// (or the "/invite/" segment) by a soft line break where the link was
// copied from. Those keyed/probed to a code that never existed and
// bypassed the bare park; the QR twins' [A-Za-z0-9_-]+ capture instead
// truncated at the first such char (or matched nothing on a leading
// one). The whole Unicode Cf category -- which no token_urlsafe code
// contains anywhere -- is now stripped in normalizeInviteCode, the
// message-parser extractor and both QR scanners.
//
// Recheck4: after the Cf strip, whitespace *inside* the segment was still
// kept by normalizeInviteCode while the other two extractors ended the
// code there -- the QR capture is [^\s/?#]+ and the message URL token is
// [^\s<"']+. So a link pasted with its surrounding sentence ("Join
// https://.../invite/CODE1 now", a deep link carrying the same) was
// probed/redeemed as "CODE1 now" and refused, and a soft-wrapped code keyed
// differently from the QR/preview form of the same payload. The normalized
// code now ends at the first whitespace; whitespace is not joined out
// because a break inside a code and prose after one are indistinguishable,
// and cutting is the only choice that never turns a valid code invalid.
//
// Recheck5: the whitespace cut ran *after* the trailing edge strip, so
// punctuation glued to the code before the prose survived the cut:
// "https://.../invite/deadCode1, and join us" normalized to "deadCode1,"
// (the comma was no longer at the string end once the sentence followed),
// and the join modal / deep link probed and redeemed that punctuated
// nonexistent code. The QR capture and the message URL token end at
// whitespace by construction and then strip their own trailing edge, so
// they already used "deadCode1" for the same payload. The trailing strip
// now runs on the whitespace-delimited segment.
//
// Recheck6 (the mirror): prose *before* the code. The leading edge needs no
// second pass -- the whitespace cut keeps a prefix of the string, so the
// segment's front is the string's front, already stripped, and the greedy
// /invite/ prefix match owns any prose or punctuation ahead of the link
// ("join us at .../invite/CODE", "(.../invite/CODE)"). What the greedy match
// got wrong is a query carrying its own /invite/ target:
// "https://.../invite/CODE1?next=/invite/CODE2" normalized to CODE2 -- a
// code that only exists in the query -- while the QR capture, which takes
// the first /invite/, scanned CODE1. The query/fragment is now cut after
// the first /invite/ run, and the message-parser URL token delegates to
// normalizeInviteCode instead of keeping a second copy that drifted the
// same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {}, currentUser: { id: 'owner-1' } };
win.AppState = globalThis.AppState;
globalThis.getAvatarColor = () => '#5865f2';
win.getAvatarColor = globalThis.getAvatarColor;
globalThis.showElementLoading = () => {};
win.showToast = () => {};
win.loadServers = async () => {};
win.selectServer = () => {};

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const {
    isDeadInviteParked,
    normalizeInviteCode,
    parkDeadInvite,
    resetDeadInviteParking,
} = await import('../../src/js/modules/servers/join-button-feedback.js');
const { joinServer: joinFromActions, handleInviteCode: handleFromActions } = await import(
    '../../src/js/modules/servers/server-actions.js',
);
const { joinServer: joinFromMembership } = await import(
    '../../src/js/modules/servers/parts/server-membership.js',
);
const { handleInviteCode: handleFromParts } = await import(
    '../../src/js/modules/servers/parts/server-unread-create.js',
);

function tick(ms = 25) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

test('normalizeInviteCode strips interleaved punctuation/slash and markdown wrappers', () => {
    const cases = [
        ['https://plexichat.app/invite/deadCode1./', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1)/', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1/.', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1**', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1`', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1>', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1~', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1?ref=x.', 'deadCode1'],
        ['_deadCode1_', 'deadCode1'],
        ['__deadCode1__', 'deadCode1'],
        ['https://plexichat.app/invite/_deadCode1_', 'deadCode1'],
        ['(deadCode1)', 'deadCode1'],
        ['`deadCode1`', 'deadCode1'],
        ['"deadCode1."', 'deadCode1'],
        ['.deadCode1.', 'deadCode1'],
        ['/deadCode1/', 'deadCode1'],
        [',deadCode1,', 'deadCode1'],
        [':deadCode1;', 'deadCode1'],
        ['(.deadCode1.)', 'deadCode1'],
        ['._deadCode1_.', 'deadCode1'],
        ['https://plexichat.app/invite/.deadCode1.', 'deadCode1'],
        ['<deadCode1<', 'deadCode1'],
        ['deadCode1<', 'deadCode1'],
        ['" _deadCode1_ "', 'deadCode1'],
        ['( deadCode1 )', 'deadCode1'],
        ['dead-Code_1x', 'dead-Code_1x'],
        ['-deadCode1', '-deadCode1'],
        ['\u201cdeadCode1\u201d', 'deadCode1'],
        ['\u2018deadCode1\u2019', 'deadCode1'],
        ['\u00abdeadCode1\u00bb', 'deadCode1'],
        ['\u200bdeadCode1\u200b', 'deadCode1'],
        ['https://plexichat.app/invite/\u201cdeadCode1\u201d', 'deadCode1'],
        ['\u200edeadCode1\u200f', 'deadCode1'],
        ['\u202adeadCode1\u202c', 'deadCode1'],
        ['\u2066deadCode1\u2069', 'deadCode1'],
        ['\u2061deadCode1\u2064', 'deadCode1'],
        ['\u00addeadCode1\u00ad', 'deadCode1'],
        ['dead\u200bCode1', 'deadCode1'],
        ['dead\u200eCode1', 'deadCode1'],
        ['dead\ufeffCode1', 'deadCode1'],
        ['https://plexichat.app/invite/dead\u200bCode1', 'deadCode1'],
        ['https://plexichat.app/inv\u200bite/deadCode1', 'deadCode1'],
        // A code ends at whitespace, the one boundary every other
        // extractor already enforced (QR capture, message URL token).
        ['https://plexichat.app/invite/deadCode1 and join us', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1\nnext line', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1\u00a0and more', 'deadCode1'],
        ['deadCode1\tmore', 'deadCode1'],
        // Punctuation glued to the code before the prose is still only the
        // segment's trailing edge once the sentence is gone.
        ['https://plexichat.app/invite/deadCode1, and join us', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1., and join us', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1) and join us', 'deadCode1'],
        ['deadCode1). and more', 'deadCode1'],
        // The mirror: prose and punctuation ahead of the code are the
        // prefix match's job, and it strips them all.
        ['join us at https://plexichat.app/invite/deadCode1', 'deadCode1'],
        ['join us at https://plexichat.app/invite/(deadCode1)', 'deadCode1'],
        ['(https://plexichat.app/invite/deadCode1)', 'deadCode1'],
        // ...but a query is prose, not a second invite path: the code in
        // "/invite/" before the [?#] wins over one the query carries.
        ['https://plexichat.app/invite/deadCode1?next=/invite/deadCode2', 'deadCode1'],
        ['https://plexichat.app/invite/deadCode1#/invite/deadCode2', 'deadCode1'],
        ['join us at https://plexichat.app/invite/deadCode1?next=/invite/deadCode2', 'deadCode1'],
        ['deadCode1', 'deadCode1'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('interleaved and wrapped forms share the bare code dead-invite park', () => {
    resetDeadInviteParking();
    try {
        parkDeadInvite('deadCode1', 'This invite has expired. Ask the server owner for a new link.');
        for (const form of [
            'https://plexichat.app/invite/deadCode1./',
            'https://plexichat.app/invite/deadCode1**',
            'https://plexichat.app/invite/deadCode1`',
            '(deadCode1)',
            '`deadCode1`',
            '_deadCode1_',
            '__deadCode1__',
            '.deadCode1.',
            '/deadCode1/',
            '(.deadCode1.)',
            'https://plexichat.app/invite/.deadCode1.',
            'deadCode1<',
            '" _deadCode1_ "',
            '\u201cdeadCode1\u201d',
            '\u200bdeadCode1\u200b',
            '\u200edeadCode1\u200f',
            'dead\u200bCode1',
            'https://plexichat.app/invite/dead\u2064Code1',
        ]) {
            assert.equal(isDeadInviteParked(form), true, `parked form ${JSON.stringify(form)}`);
        }
        assert.equal(isDeadInviteParked('https://plexichat.app/invite/deadCode1 and join us'), true,
            'a prose suffix after the code still hits the bare park');
        assert.equal(isDeadInviteParked('https://plexichat.app/invite/deadCode1, and join us'), true,
            'punctuation glued before the prose suffix still hits the bare park');
        assert.equal(isDeadInviteParked('freshCode2./'), false, 'punctuation alone never parks a fresh code');
    } finally {
        resetDeadInviteParking();
    }
});

test('a bare invite link with interleaved trailing punctuation still previews', async () => {
    const probes = [];
    win.PlexiAPI = {
        getInvite: async (code) => {
            probes.push(code);
            if (code === 'CODE1234') return { server_name: 'Srv', server_id: 's9', member_count: 3 };
            return { error: { code: 'invite_not_found', message: 'Invite not found' } };
        },
    };
    win.joinServer = async () => true;
    win.showToast = () => {};
    resetDeadInviteParking();
    try {
        for (const content of [
            'join https://plexichat.app/invite/CODE1234./ today',
            'join https://plexichat.app/invite/CODE1234** today',
            'join https://plexichat.app/invite/CODE1234` today',
            '(https://plexichat.app/invite/CODE1234/)',
            'join https://plexichat.app/invite/.CODE1234. today',
            'join https://plexichat.app/invite/_CODE1234_ today',
            'join https://plexichat.app/invite/CODE1234\u201d today',
            'join https://plexichat.app/invite/\u201cCODE1234\u201d today',
            'join https://plexichat.app/invite/CODE1234, today',
            'join https://plexichat.app/invite/CODE1234?next=/invite/OTHER5678',
            'join us at https://plexichat.app/invite/CODE1234',
            '(https://plexichat.app/invite/CODE1234)',
            'join https://plexichat.app/invite/CODE1234\u200b today',
            'join https://plexichat.app/invite/CODE1234\u200f today',
            'join https://plexichat.app/invite/CO\u200bDE1234 today',
            'join https://plexichat.app/invite/CO\u00adDE1234 today',
        ]) {
            probes.length = 0;
            const host = win.document.createElement('div');
            host.innerHTML = MessageParser.renderMessageContent(content);
            win.document.body.appendChild(host);
            await tick();
            assert.deepEqual(probes, ['CODE1234'], `probe uses the clean code for ${JSON.stringify(content)}`);
            assert.equal(host.innerHTML.includes('>Join Server<'), true,
                `preview renders Join Server for ${JSON.stringify(content)}`);
            assert.equal(host.innerHTML.includes('data-invite-code="CODE1234"'), true,
                `embed carries the bare code for ${JSON.stringify(content)}`);
        }
    } finally {
        resetDeadInviteParking();
    }
});

for (const [label, handleInviteCode] of [
    ['server-actions.js', handleFromActions],
    ['server-unread-create.js', handleFromParts],
]) {
    test(`${label}: a punctuated deep-link code probes and redeems the bare code`, async () => {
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
            await handleInviteCode('https://plexichat.example/invite/CODE9./');
            assert.deepEqual(probes, ['CODE9'], 'probe uses the bare code');
            assert.deepEqual(redeems, ['CODE9'], 'redeem uses the bare code');
            // A deep link carrying a link embedded in text must stop at the
            // whitespace, exactly as the in-message URL token does.
            await handleInviteCode('https://plexichat.example/invite/CODE9 and more text');
            assert.deepEqual(probes, ['CODE9', 'CODE9'], 'a prose suffix does not ride into the probe');
            assert.deepEqual(redeems, ['CODE9', 'CODE9'], 'a prose suffix does not ride into the redeem');
            // Punctuation glued to the code before the prose must not ride
            // in either: the QR capture and the message URL token strip
            // their trailing edge after ending at the whitespace.
            await handleInviteCode('https://plexichat.example/invite/CODE9, and more text');
            assert.deepEqual(probes, ['CODE9', 'CODE9', 'CODE9'], 'a punctuated prose suffix does not ride into the probe');
            assert.deepEqual(redeems, ['CODE9', 'CODE9', 'CODE9'], 'a punctuated prose suffix does not ride into the redeem');
            // The mirror: prose before the code. A query may carry its own
            // /invite/ target, but it is prose -- the path's code is the invite.
            await handleInviteCode('https://plexichat.example/invite/CODE9?next=/invite/OTHER9');
            assert.deepEqual(probes, ['CODE9', 'CODE9', 'CODE9', 'CODE9'], 'a query /invite/ target does not win the probe');
            assert.deepEqual(redeems, ['CODE9', 'CODE9', 'CODE9', 'CODE9'], 'a query /invite/ target does not win the redeem');
        } finally {
            resetDeadInviteParking();
        }
    });
}

for (const [label, joinServer] of [
    ['server-actions.js', joinFromActions],
    ['server-membership.js', joinFromMembership],
]) {
    test(`${label}: joinServer sends the bare code for punctuated and query forms`, async () => {
        const sent = [];
        globalThis.PlexiAPI = {
            joinServer: async (code) => { sent.push(code); return { server_id: 's9' }; },
        };
        win.PlexiAPI = globalThis.PlexiAPI;
        win.showToast = () => {};
        win.loadServers = async () => {};
        win.selectServer = () => {};
        resetDeadInviteParking();
        try {
            const first = await joinServer('https://plexichat.example/invite/CODE7?ref=x.');
            assert.equal(first.server_id, 's9', 'query-carrying punctuated form joins');
            const second = await joinServer('CODE8.');
            assert.equal(second.server_id, 's9', 'bare punctuated form joins');
            assert.deepEqual(sent, ['CODE7', 'CODE8'], 'both forms redeem the bare code');
        } finally {
            resetDeadInviteParking();
        }
    });
}
