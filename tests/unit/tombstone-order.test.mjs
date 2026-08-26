import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// REGRESSION (W8-RFA issue 8, client half): the server emits a dual
// tombstone on delete — MESSAGE_UPDATE(deleted=true) followed by
// MESSAGE_DELETE (pinned server-side in
// plexichat/src/tests/api/test_dual_tombstone_contract.py). The client
// must tolerate BOTH arrival orders and converge on "message gone"
// without resurrecting it when the tombstone UPDATE lands after the
// DELETE.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const CHANNEL = 'chan-1';

function makeAppState() {
    const state = {
        currentChannel: { id: CHANNEL },
        messages: {
            [CHANNEL]: [
                {
                    id: 'msg-9',
                    channel_id: CHANNEL,
                    content: 'hello',
                    created_at: 1700000000000,
                    edited_at: null,
                    deleted: false,
                    read_count: 0,
                    delivery_count: 0,
                    read_by: [],
                },
            ],
        },
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

function tombstoneUpdate() {
    return {
        id: 'msg-9',
        channel_id: CHANNEL,
        content: '',
        deleted: true,
        read_count: 0,
        delivery_count: 0,
    };
}

function messageDelete() {
    return { id: 'msg-9', channel_id: CHANNEL };
}

test('UPDATE-tombstone then DELETE converges to removed', () => {
    const state = makeAppState();
    let removedRendered = false;
    MessageState.handleMessageUpdate(tombstoneUpdate(), {});
    assert.equal(state.messages[CHANNEL][0].deleted, true);
    MessageState.handleMessageDelete(messageDelete(), {
        onMessageDeleteRender: () => {
            removedRendered = true;
        },
    });
    assert.equal(removedRendered, true);
    assert.equal(
        state.messages[CHANNEL].some((m) => m.id === 'msg-9'),
        false
    );
});

test('DELETE then late tombstone UPDATE does not resurrect the message', () => {
    const state = makeAppState();
    MessageState.handleMessageDelete(messageDelete(), {});
    MessageState.handleMessageUpdate(tombstoneUpdate(), {});
    assert.equal(
        state.messages[CHANNEL].some((m) => m.id === 'msg-9'),
        false
    );
});
