// Regression: the send handoff is an async continuation, and more than one can
// be in flight. The composer has its own in-flight guard, but the sticker
// button, the poll modal and slash-command polls call MessageState.sendMessage
// directly, so two POSTs can overlap, a POST can settle after the user switched
// channels, and a refused POST can be retried. Each continuation must apply its
// own result exactly once, to the channel it was sent to, and must not consume
// reply state that a newer send (or a newer reply) owns.
//
// Plain stubs only: no happy-dom, no DOM deep-diff. Assertions are scalar
// (API channel ids, handled ids/channels joined, toast count, clearReplyTo
// count, replyingTo id, cached row order).
import test from 'node:test';
import assert from 'node:assert/strict';

const handled = [];
const toasts = [];
let clearReplyCalls = 0;
const apiChannelIds = [];
// One deferred per PlexiAPI.sendMessage call, in call order, so a test can
// settle the POSTs in any order it likes.
const pending = [];

const win = {
    showToast(message, type) {
        toasts.push({ message: String(message), type: String(type) });
    },
    stopTypingIndicator() {},
    clearReplyTo() {
        clearReplyCalls += 1;
        globalThis.AppState.replyingTo = null;
    },
    handleNewMessage(data) {
        handled.push(data);
        const channelId = data.channel_id;
        const list = globalThis.AppState.messages[channelId] || (globalThis.AppState.messages[channelId] = []);
        list.push(data);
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
    sendMessage(channelId) {
        apiChannelIds.push(String(channelId));
        return new Promise((resolve, reject) => { pending.push({ resolve, reject }); });
    },
};

await import('../../src/js/modules/messages/message-state.js');
const sendMessage = win.MessageState.sendMessage.bind(win.MessageState);

function reset() {
    handled.length = 0;
    toasts.length = 0;
    clearReplyCalls = 0;
    apiChannelIds.length = 0;
    pending.length = 0;
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.replyingTo = null;
    globalThis.AppState.messages = {};
}

test('overlapping sends across a channel switch stay on their own channel when settled out of order', async () => {
    reset();
    globalThis.AppState.replyingTo = { id: 'msg-a1' };

    const sendA = sendMessage('from a', 'msg-a1');
    // The user switches channel and sends again before the first POST settles.
    globalThis.AppState.currentChannel = { id: 'channel-b' };
    globalThis.AppState.replyingTo = { id: 'msg-b1' };
    const sendB = sendMessage('from b', 'msg-b1');

    assert.equal(apiChannelIds.join(','), 'channel-a,channel-b',
        'each POST targets the channel it was typed in');

    // Reverse of the send order: the newer send settles first, the older late.
    pending[1].resolve({ id: 'sent-b' });
    const resultB = await sendB;
    pending[0].resolve({ id: 'sent-a' });
    const resultA = await sendA;

    assert.equal(handled.map((m) => `${m.channel_id}:${m.id}`).join(','),
        'channel-b:sent-b,channel-a:sent-a',
        'each result is handed off to its own channel, exactly once');
    assert.equal(resultB.channel_id, 'channel-b');
    assert.equal(resultA.channel_id, 'channel-a');
    assert.equal(clearReplyCalls, 1,
        'only the send matching the current channel consumes a reply');
});

test('a late older send cannot consume the reply target of a newer send or reply', async () => {
    reset();
    globalThis.AppState.replyingTo = { id: 'msg-1' };
    const first = sendMessage('first', 'msg-1');
    // The user moves the reply target and sends again before the first settles.
    globalThis.AppState.replyingTo = { id: 'msg-2' };
    const second = sendMessage('second', 'msg-2');

    pending[1].resolve({ id: 'sent-second' });
    await second;
    assert.equal(clearReplyCalls, 1, 'the current send consumes its own reply');
    // A fresh reply is started before the older continuation settles.
    globalThis.AppState.replyingTo = { id: 'msg-3' };
    pending[0].resolve({ id: 'sent-first' });
    await first;

    assert.equal(clearReplyCalls, 1, 'the late send does not clear the fresh reply');
    assert.equal(globalThis.AppState.replyingTo?.id, 'msg-3', 'the fresh reply survives');
    assert.equal(handled.map((m) => m.id).join(','), 'sent-second,sent-first',
        'both results are applied exactly once, in settlement order');
    assert.equal(globalThis.AppState.messages['channel-a'].map((m) => m.id).join(','),
        'sent-second,sent-first',
        'the cached rows hold each result once, in settlement order');
});

test('a failed send followed by a successful retry applies only the retry', async () => {
    reset();
    globalThis.AppState.replyingTo = { id: 'msg-1' };

    const failed = sendMessage('retry me', 'msg-1');
    pending[0].resolve({ error: { message: 'boom' } });
    const failedResult = await failed;

    assert.equal(failedResult, null, 'the failed attempt reports the null sentinel');
    assert.equal(toasts.length, 1, 'the failure is announced once');
    assert.equal(handled.length, 0, 'a refused send applies nothing');
    assert.equal(clearReplyCalls, 0, 'a refused send consumes no reply');

    const retry = sendMessage('retry me', 'msg-1');
    pending[1].resolve({ id: 'sent-retry' });
    const retryResult = await retry;

    assert.equal(retryResult.channel_id, 'channel-a');
    assert.equal(handled.map((m) => m.id).join(','), 'sent-retry', 'only the retry is handed off');
    assert.equal(toasts.length, 1, 'the retry adds no error toast');
    assert.equal(clearReplyCalls, 1, 'the retry consumes the reply once');
});

test('a rejected attempt settling after the retry succeeds neither reorders nor duplicates the handoff', async () => {
    reset();

    const failed = sendMessage('retry me');
    const retry = sendMessage('retry me');
    pending[1].resolve({ id: 'sent-retry' });
    await retry;
    // The first POST rejects only after the retry already succeeded.
    pending[0].reject(new Error('late network error'));
    const failedResult = await failed;

    assert.equal(failedResult, null, 'the late rejection still reports failure');
    assert.equal(handled.map((m) => m.id).join(','), 'sent-retry',
        'the late failure does not hand off or reorder anything');
    assert.equal(globalThis.AppState.messages['channel-a'].length, 1,
        'the channel holds the retry row once');
    assert.equal(clearReplyCalls, 1, 'the retry still consumes its reply exactly once');
});
