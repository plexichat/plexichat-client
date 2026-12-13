// UX regression: a bare invite link written inside a sentence was never
// previewed. renderMessageContent's URL token is greedy ([^\s<"']+), so
// ".../invite/CODE1234.", "(.../invite/CODE1234)", ".../invite/CODE1234/"
// and the markdown "[join](.../invite/CODE1234)" all captured the trailing
// punctuation into the invite code. The probe then looked up a code that
// never existed (and parked/checked the dotted form in the dead-invite
// registry, bypassing the bare code's park), so the placeholder link stayed
// forever and no Join preview rendered. The extraction now strips trailing
// punctuation/closers/slash, and normalizeInviteCode keys the registry the
// same way. Scalar assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [] };
win.AppState = globalThis.AppState;
globalThis.getAvatarColor = () => '#5865f2';
win.getAvatarColor = globalThis.getAvatarColor;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const {
    isDeadInviteParked,
    normalizeInviteCode,
    parkDeadInvite,
    resetDeadInviteParking,
} = await import('../../src/js/modules/servers/join-button-feedback.js');

function tick() {
    return new Promise((resolve) => { setTimeout(resolve, 25); });
}

function installApi() {
    const state = { probes: [] };
    win.PlexiAPI = {
        getInvite: async (code) => {
            state.probes.push(code);
            if (code === 'CODE1234') {
                return { server_name: 'Srv', server_id: 's9', member_count: 3 };
            }
            return { error: { code: 'invite_not_found', message: 'Invite not found' } };
        },
    };
    win.joinServer = async () => true;
    win.showToast = () => {};
    resetDeadInviteParking();
    return state;
}

async function renderAndSettle(content) {
    const host = win.document.createElement('div');
    host.innerHTML = MessageParser.renderMessageContent(content);
    win.document.body.appendChild(host);
    await tick();
    return host;
}

test('a bare invite link at the end of a sentence still previews', async () => {
    const state = installApi();
    try {
        for (const content of [
            'join https://plexichat.app/invite/CODE1234.',
            '(https://plexichat.app/invite/CODE1234)',
            'https://plexichat.app/invite/CODE1234/',
            '[join](https://plexichat.app/invite/CODE1234)',
            'see https://plexichat.app/invite/CODE1234, thanks',
        ]) {
            state.probes.length = 0;
            const host = await renderAndSettle(content);
            assert.deepEqual(state.probes, ['CODE1234'],
                `probe uses the clean code for ${JSON.stringify(content)}`);
            assert.equal(host.innerHTML.includes('>Join Server<'), true,
                `preview renders Join Server for ${JSON.stringify(content)}`);
            assert.equal(host.innerHTML.includes('invite/CODE1234.'), false,
                `preview replaces the placeholder link for ${JSON.stringify(content)}`);
        }
    } finally {
        resetDeadInviteParking();
    }
});

test('punctuated forms share the bare code park in the registry', () => {
    resetDeadInviteParking();
    try {
        parkDeadInvite('deadCode1', 'This invite has expired. Ask the server owner for a new link.');
        assert.equal(isDeadInviteParked('https://plexichat.app/invite/deadCode1.'), true,
            'sentence-punctuated link form hits the bare park');
        assert.equal(isDeadInviteParked('deadCode1/'), true,
            'trailing-slash form hits the bare park');
        assert.equal(isDeadInviteParked('deadCode1?ref=x'), true,
            'query form hits the bare park');
        assert.equal(normalizeInviteCode('https://plexichat.app/invite/deadCode1.'), 'deadCode1');
        assert.equal(normalizeInviteCode('https://plexichat.app/invite/freshCode2?ref=x'), 'freshCode2');
        assert.equal(isDeadInviteParked('freshCode2.'), false,
            'punctuation alone never parks a fresh code');
    } finally {
        resetDeadInviteParking();
    }
});
