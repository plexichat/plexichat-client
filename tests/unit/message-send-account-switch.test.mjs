// Regression: a same-tab account switch during an in-flight send reused the
// continuation for the wrong account.
//
// MessageState.sendMessage() pinned the channel but not the account. After the
// POST resolved it handed the result to handleNewMessage() (filing the previous
// account's message into the new account's state), showed its error toast and
// let the composer settle clear the new account's draft for the same channel id.
// The continuation must be dropped when the signed-in account changed.
//
// Plain stubs only: no happy-dom, no DOM deep-diff. Assertions are scalar.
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

const toasts = [];
const win = {
    showToast(message, type) { toasts.push({ message, type }); },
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
    toasts.length = 0;
    handled = [];
    clearReplyCalls = 0;
    apiChannelIds = [];
    resolveSend = null;
}


test('an account switch during an in-flight send drops the handoff and reply clear', async () => {
    reset();
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.currentUser = { id: 'user-a' };
    globalThis.AppState.replyingTo = { id: 'msg-a1' };

    const pending = sendMessage('hello a', 'msg-a1');
    // Same-tab account switch: the module (and this continuation) is reused.
    globalThis.AppState.currentUser = { id: 'user-b' };
    globalThis.AppState.replyingTo = { id: 'msg-b1' };
    resolveSend({ id: 'msg-sent-a' });
    const result = await pending;

    assert.equal(result, null, 'the previous account send reports no success to the new one');
    assert.equal(handled.length, 0, 'the sent message is not handed to the new account');
    assert.equal(clearReplyCalls, 0, 'the new account reply target is not cleared');
    assert.equal(globalThis.AppState.replyingTo?.id, 'msg-b1', 'the new reply target survives');
});

test('an account switch before a refused send suppresses the error toast', async () => {
    reset();
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.currentUser = { id: 'user-a' };

    const pending = sendMessage('hello a', null);
    globalThis.AppState.currentUser = { id: 'user-b' };
    resolveSend({ error: { message: 'nope' } });
    const result = await pending;

    assert.equal(result, null);
    assert.equal(toasts.length, 0, 'the previous account error is not announced in the new one');
});

test('a same-account send still hands off and clears the consumed reply', async () => {
    reset();
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.currentUser = { id: 'user-a' };
    globalThis.AppState.replyingTo = { id: 'msg-a1' };

    const pending = sendMessage('hi a', 'msg-a1');
    resolveSend({ id: 'msg-sent-a2' });
    const result = await pending;

    assert.equal(result.channel_id, 'channel-a');
    assert.equal(handled.length, 1);
    assert.equal(clearReplyCalls, 1, 'the consumed reply is cleared exactly once');
});
