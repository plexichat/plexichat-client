// Service events (joins, leaves, renames) are authored by id 0, not a user.
// The live-message handler counted them as unread activity and, in a DM,
// kicked off a friends-list refresh, so an unrelated channel's join notice
// produced a phantom unread badge. They must be stored and painted but not
// counted.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const ACTIVE_CHANNEL = 'chan-active';
const OTHER_CHANNEL = 'chan-other';

function makeState() {
    const state = {
        currentUser: { id: 'user-1' },
        currentChannel: { id: ACTIVE_CHANNEL },
        messages: {},
        unreadCounts: {},
        typingUsers: {},
        dmChannels: [],
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

test('a system event in another channel does not count as unread', () => {
    const state = makeState();
    const painted = [];
    MessageState.handleNewMessage({
        id: 'sys-1',
        channel_id: OTHER_CHANNEL,
        author_id: '0',
        author_username: 'User 0',
        content: 'Ada joined the conversation',
        created_at: Date.now(),
        metadata: { system: true, event_type: 'user_added' },
    }, { onNewMessageRender: (msg) => painted.push(msg) });

    assert.equal(state.messages[OTHER_CHANNEL].length, 1, 'event is still stored');
    assert.equal(state.unreadCounts[OTHER_CHANNEL] || 0, 0, 'service events are not unread messages');
    assert.equal(painted.length, 0, 'other-channel rows are not painted into the active view');
});

test('a user message in another channel still counts as unread', () => {
    const state = makeState();
    MessageState.handleNewMessage({
        id: 'msg-1',
        channel_id: OTHER_CHANNEL,
        author_id: 'user-2',
        author_username: 'ana',
        content: 'hello',
        created_at: Date.now(),
    }, {});

    assert.equal(state.unreadCounts[OTHER_CHANNEL], 1);
});
