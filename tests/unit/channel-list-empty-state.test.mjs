import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

// renderChannelList reads these as globals at call time.
globalThis.AppState = {
    channels: {},
    unreadCounts: {},
    currentServer: null,
    currentUser: null,
};

const { renderChannelList } = await import('../../src/js/modules/servers/channels.js');

function listWithChannels(channels) {
    globalThis.AppState.channels = { s1: channels };
    // No currentServer and no hasPermission bridge => canManageChannels is
    // false, so the only thing that could fill the list is an empty state.
    globalThis.AppState.currentServer = null;
    document.body.innerHTML = '<div id="channel-list"></div>';
    const list = document.getElementById('channel-list');
    renderChannelList('s1');
    return list;
}

test('an empty channel list shows a user-facing empty-state message', () => {
    const list = listWithChannels([]);
    const text = list.textContent || '';
    assert.ok(
        text.includes('No channels'),
        'expected a visible "No channels" empty-state message when the server has zero channels',
    );
});

test('the empty state is exposed as a status region for assistive tech', () => {
    const list = listWithChannels([]);
    assert.ok(list.querySelector('[role="status"]'), 'expected a role="status" empty-state region');
});
