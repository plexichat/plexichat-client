// Regression: opening a DM always re-created the conversation over the
// network, even when the sidebar row already represented an existing DM
// channel, and a newly created conversation never reached the friends
// sidebar state. A row's known channel id must be opened directly, and a
// freshly created channel must be registered so it appears without a reload.
//
// dm.js reads AppState / PlexiAPI / window as globals at call time, so plain
// object stubs are enough -- no DOM and no happy-dom graph.

import test from 'node:test';
import assert from 'node:assert/strict';

const calls = { create: [], select: [], toast: [], render: 0 };
let createImpl = null;

function reset() {
    calls.create = [];
    calls.select = [];
    calls.toast = [];
    calls.render = 0;
    createImpl = (userId) => ({
        id: 'dm-new',
        channel_type: 'dm',
        recipient_id: userId,
        recipient: { id: userId, username: 'Peer' },
    });
    globalThis.AppState = {
        currentUser: { id: 'me', username: 'Me' },
        dmChannels: [],
    };
}

globalThis.window = {
    selectChannel: async (id) => { calls.select.push(String(id)); },
    showToast: (message, kind) => { calls.toast.push({ message, kind }); },
    renderFriendsList: () => { calls.render += 1; },
};
globalThis.PlexiAPI = {
    createDM: async (userId) => {
        calls.create.push(String(userId));
        return createImpl(userId);
    },
    request: async () => ({ id: 'notes-1' }),
};

const { openDM } = await import('../../src/js/friends/actions/dm.js');

test('an existing conversation is opened by channel id without creating it again', async () => {
    reset();
    AppState.dmChannels = [{ id: 'dm-1', recipient: { id: '42', username: 'Peer' } }];

    await openDM('42', 'dm-1');

    assert.deepEqual(calls.select, ['dm-1'], 'selects the known conversation');
    assert.deepEqual(calls.create, [], 'must not POST a new DM for a known channel');
    assert.equal(calls.render, 0, 'no sidebar rebuild is needed');
});

test('the channel id is authoritative even when the row is not in dmChannels', async () => {
    reset();

    await openDM('42', 'dm-9');

    assert.deepEqual(calls.select, ['dm-9']);
    assert.deepEqual(calls.create, []);
});

test('a new conversation is created, registered in the sidebar state and rendered', async () => {
    reset();

    await openDM('42');

    assert.deepEqual(calls.create, ['42'], 'creates the conversation once');
    assert.deepEqual(calls.select, ['dm-new'], 'opens the created conversation');
    assert.deepEqual(AppState.dmChannels.map(ch => ch.id), ['dm-new'], 'registered for the sidebar');
    assert.equal(calls.render, 1, 'sidebar re-rendered so the row appears immediately');
});

test('an already-registered conversation is not duplicated', async () => {
    reset();
    AppState.dmChannels = [{ id: 'dm-new', recipient: { id: '42', username: 'Peer' } }];

    await openDM('42');

    assert.deepEqual(AppState.dmChannels.map(ch => ch.id), ['dm-new']);
    assert.equal(calls.render, 0, 'no rebuild when nothing new was learned');
});

test('a failed creation toasts an error and opens nothing', async () => {
    reset();
    createImpl = () => ({ error: { message: 'recipient has DMs disabled' } });

    await openDM('42');

    assert.deepEqual(calls.select, [], 'no channel is opened on failure');
    assert.equal(calls.toast.length, 1);
    assert.equal(calls.toast[0].kind, 'error');
    assert.match(calls.toast[0].message, /DMs disabled/);
    assert.deepEqual(AppState.dmChannels, [], 'failed creation never enters sidebar state');
});

test('opening your own conversation goes to personal notes', async () => {
    reset();

    await openDM('me');

    assert.deepEqual(calls.select, ['notes-1']);
    assert.deepEqual(calls.create, [], 'self never creates a DM channel');
});
