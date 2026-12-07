// Regression: the Invite modal is shared by server and channel invites, and
// its Expires After / Max Uses selects regenerate the invite on change. The
// scope of the invite created last is what those controls must regenerate:
// after one server invite, a later channel invite's control change used to
// regenerate the stale server invite and replace the link on screen.
// Scalar assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { inviteRegenerationTarget } from '../../src/js/app/invite-scope.js';

test('a recorded server invite wins until another scope replaces it', () => {
    const target = inviteRegenerationTarget({
        currentInviteServerId: 'server-1',
        currentInviteChannelId: null,
        currentChannel: { id: 'active-channel' },
    });
    assert.equal(target.type, 'server');
    assert.equal(target.id, 'server-1');
});

test('a channel invite regenerates its own channel, not the active one', () => {
    const target = inviteRegenerationTarget({
        currentInviteServerId: null,
        currentInviteChannelId: 'invited-channel',
        currentChannel: { id: 'active-channel' },
    });
    assert.equal(target.type, 'channel');
    assert.equal(target.id, 'invited-channel');
});

test('without a recorded scope the active channel is the fallback', () => {
    const target = inviteRegenerationTarget({ currentChannel: { id: 'active-channel' } });
    assert.equal(target.type, 'channel');
    assert.equal(target.id, 'active-channel');
    assert.equal(inviteRegenerationTarget({}), null);
});

// Behavioural half: creating a channel invite must replace any stale
// server-invite scope, otherwise the resolver above keeps returning it.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
window.openModal = () => {};
globalThis.AppState = {
    unreadCounts: {},
    currentInviteServerId: 'server-1',
    currentInviteChannelId: null,
    currentInviteCode: 'SERVERCODE',
    currentChannel: { id: 'active-channel' },
};
globalThis.PlexiAPI = {
    createInvite: async () => ({ code: 'CHANCODE' }),
};

await import('../../src/js/channels.js');

test('creating a channel invite clears the stale server scope it replaces', async () => {
    document.body.innerHTML = `
        <input id="invite-link" />
        <select id="invite-max-age"><option value="86400" selected>1 day</option></select>
        <select id="invite-max-uses"><option value="0" selected>No limit</option></select>
    `;
    await window.createChannelInvite('invited-channel');

    assert.equal(globalThis.AppState.currentInviteServerId, null,
        'the earlier server invite is no longer the modal target');
    assert.equal(globalThis.AppState.currentInviteChannelId, 'invited-channel',
        'the channel whose invite is shown becomes the target');
    assert.equal(
        document.getElementById('invite-link').value,
        'https://plexichat.example/invite/CHANCODE',
        'the created link is displayed',
    );
});
