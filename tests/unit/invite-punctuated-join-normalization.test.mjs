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
        ]) {
            assert.equal(isDeadInviteParked(form), true, `parked form ${JSON.stringify(form)}`);
        }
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
            'join https://plexichat.app/invite/CODE1234\u200b today',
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
