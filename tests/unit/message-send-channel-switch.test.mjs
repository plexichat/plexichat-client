/**
 * Switching channels while a send is in flight must not misroute the result.
 *
 * MessageState.sendMessage reads AppState.currentChannel again after its
 * await: when the server result omits channel_id the sent message was
 * attributed to whatever channel is current at resolution time (and
 * handleNewMessage then filed/rendered it there), and the unconditional
 * clearReplyTo() wiped a fresh reply started in the new channel. The
 * destination must be pinned before the first await, like editMessage and
 * deleteMessage in the same module already do.
 *
 * Plain stubs only: no happy-dom, no DOM deep-diff. Assertions are scalar
 * (api channel id, result/handles channel_id, clearReplyTo call count,
 * replyingTo id).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

let handled = [];
let clearReplyCalls = 0;
let apiChannelIds = [];
let resolveSend = null;

const win = {
    showToast() {},
    stopTypingIndicator() {},
    clearReplyTo() {
        clearReplyCalls += 1;
        globalThis.AppState.replyingTo = null;
    },
    handleNewMessage(data) {
        handled.push(data);
    },
};
globalThis.window = win;
globalThis.showToast = win.showToast;
globalThis.AppState = {
    currentChannel: { id: 'channel-a' },
    currentUser: { id: 'user-1' },
    messages: {},
    relationships: [],
    replyingTo: null,
    typingUsers: {},
    unreadCounts: {},
};
globalThis.PlexiAPI = {
    sendMessage: (channelId) => {
        apiChannelIds.push(String(channelId));
        return new Promise((resolve) => { resolveSend = resolve; });
    },
};

await import('../../src/js/modules/messages/message-state.js');
const sendMessage = win.MessageState.sendMessage.bind(win.MessageState);

function reset() {
    handled = [];
    clearReplyCalls = 0;
    apiChannelIds = [];
    resolveSend = null;
}

test('a switch during an in-flight send keeps the result on the sending channel', async () => {
    reset();
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.replyingTo = { id: 'msg-a1' };

    const pending = sendMessage('hello a', 'msg-a1');
    // The user moves to channel-b and starts a fresh reply there while the
    // channel-a send is still in flight.
    globalThis.AppState.currentChannel = { id: 'channel-b' };
    globalThis.AppState.replyingTo = { id: 'msg-b1' };
    // Server result carries no channel_id, so the fallback attribution decides.
    resolveSend({ id: 'msg-sent-a' });
    const result = await pending;

    assert.equal(apiChannelIds[0], 'channel-a', 'the API call targets the sending channel');
    assert.equal(result.channel_id, 'channel-a', 'the result is attributed to the sending channel, not the new one');
    assert.equal(handled.length, 1, 'the sent message is handed off once');
    assert.equal(handled[0].channel_id, 'channel-a', 'handleNewMessage files it under the sending channel');
    assert.equal(clearReplyCalls, 0, 'a late resolution must not clear the new channel\u2019s reply');
    assert.equal(globalThis.AppState.replyingTo?.id, 'msg-b1', 'the new channel\u2019s reply target survives');
});

test('a same-channel send still attributes the result and clears the consumed reply', async () => {
    reset();
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.replyingTo = { id: 'msg-a1' };

    const pending = sendMessage('hi a', 'msg-a1');
    resolveSend({ id: 'msg-sent-a2' });
    const result = await pending;

    assert.equal(result.channel_id, 'channel-a');
    assert.equal(handled[0].channel_id, 'channel-a');
    assert.equal(clearReplyCalls, 1, 'the consumed reply is cleared exactly once');
    assert.equal(globalThis.AppState.replyingTo, null);
});

test('leaving the channel entirely mid-send still attributes the result instead of throwing', async () => {
    reset();
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.replyingTo = null;

    const pending = sendMessage('hi again', null);
    globalThis.AppState.currentChannel = null;
    resolveSend({ id: 'msg-sent-a3' });
    const result = await pending;

    assert.equal(result.channel_id, 'channel-a', 'the pinned channel survives a null currentChannel');
    assert.equal(handled[0].channel_id, 'channel-a');
});
