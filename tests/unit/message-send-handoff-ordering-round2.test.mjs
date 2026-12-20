// Regression (round 2): the send handoff shares its async continuation with
// the gateway. A reconnect replays MESSAGE_CREATE for messages the REST POST
// also returns, a send can settle after the channel that owned the draft was
// deleted, and a refused send can be retried more than once. Each continuation
// must deliver the message exactly once -- never twice, never not at all --
// and must only consume the reply it owns.
//
// Plain stubs only: no happy-dom, no DOM deep-diff. Assertions are scalar
// (handled ids, cached row ids, API channel ids, toast count, clearReplyTo
// count, replyingTo id, channel-list membership).
import test from 'node:test';
import assert from 'node:assert/strict';

const handled = [];
const toasts = [];
const apiChannelIds = [];
let clearReplyCalls = 0;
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
    // Both the gateway's MESSAGE_CREATE (including a post-reconnect replay)
    // and sendMessage's success handoff call this, exactly as the real
    // messages.js bridge does. Running the real handler keeps the by-id
    // dedupe under test instead of stubbing it away.
    handleNewMessage(data) {
        handled.push(data);
        win.MessageState.handleNewMessage(data, {});
    },
};
globalThis.window = win;
globalThis.showToast = win.showToast;
globalThis.AppState = {
    currentChannel: { id: 'channel-a' },
    currentUser: { id: 'user-1' },
    messages: {},
    channels: {},
    relationships: [],
    replyingTo: null,
    typingUsers: {},
    unreadCounts: {},
    dmChannels: [],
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
    apiChannelIds.length = 0;
    pending.length = 0;
    clearReplyCalls = 0;
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.replyingTo = null;
    globalThis.AppState.messages = {};
    globalThis.AppState.channels = {};
}

function rowIds(channelId) {
    return (globalThis.AppState.messages[channelId] || []).map((m) => m.id).join(',');
}

test('control: the shared handler still appends distinct message ids', () => {
    reset();
    win.handleNewMessage({ id: 'm-1', channel_id: 'channel-a', author_id: 'user-1' });
    win.handleNewMessage({ id: 'm-2', channel_id: 'channel-a', author_id: 'user-1' });
    assert.equal(rowIds('channel-a'), 'm-1,m-2',
        'the one-row assertions below are dedupe, not a handler that drops every handoff');
});

test('a post-reconnect replay landing before the send handoff is not delivered twice', async () => {
    reset();
    globalThis.AppState.replyingTo = { id: 'msg-a1' };
    const send = sendMessage('hello a', 'msg-a1');

    // Reconnect: READY refreshes the channel object (same id) and the gateway
    // replays the message the still-in-flight POST is about to return.
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    win.handleNewMessage({ id: 'sent-1', channel_id: 'channel-a', author_id: 'user-1' });
    assert.equal(rowIds('channel-a'), 'sent-1', 'the replay paints the row once');

    pending[0].resolve({ id: 'sent-1' });
    const result = await send;

    assert.equal(result.channel_id, 'channel-a');
    assert.equal(handled.map((m) => m.id).join(','), 'sent-1,sent-1',
        'both the replay and the POST handoff ran');
    assert.equal(rowIds('channel-a'), 'sent-1',
        'the POST handoff adds no duplicate row for the replayed message');
    assert.equal(clearReplyCalls, 1, 'the send still consumes its reply exactly once');
});

test('a replay landing after the send handoff does not duplicate the delivered row', async () => {
    reset();
    globalThis.AppState.replyingTo = { id: 'msg-a1' };
    const send = sendMessage('hello a', 'msg-a1');
    pending[0].resolve({ id: 'sent-2' });
    await send;

    // The resumed session replays the event the POST already handed off.
    win.handleNewMessage({ id: 'sent-2', channel_id: 'channel-a', author_id: 'user-1' });

    assert.equal(handled.map((m) => m.id).join(','), 'sent-2,sent-2',
        'the replay was attempted, then deduped by id');
    assert.equal(rowIds('channel-a'), 'sent-2', 'the channel still holds the row once');
    assert.equal(clearReplyCalls, 1, 'the replay cannot consume a reply');
});

test('a send settling after its draft channel is deleted stays pinned to it', async () => {
    reset();
    globalThis.AppState.channels = { 'server-1': [{ id: 'channel-a' }, { id: 'channel-b' }] };
    globalThis.AppState.currentChannel = { id: 'channel-a' };
    globalThis.AppState.replyingTo = { id: 'msg-a1' };
    const send = sendMessage('hello a', 'msg-a1');

    // CHANNEL_DELETE for the open channel: handleChannelDelete drops it from
    // the list and clears currentChannel.
    globalThis.AppState.channels['server-1'] = globalThis.AppState.channels['server-1']
        .filter((c) => c.id !== 'channel-a');
    globalThis.AppState.currentChannel = null;
    // The user opens another channel and starts a fresh reply there.
    globalThis.AppState.currentChannel = { id: 'channel-b' };
    globalThis.AppState.replyingTo = { id: 'msg-b1' };

    pending[0].resolve({ id: 'sent-a' });
    const result = await send;

    assert.equal(result.channel_id, 'channel-a', 'the result keeps the sending channel');
    assert.equal(rowIds('channel-a'), 'sent-a',
        'the sent row is kept exactly once under the deleted channel');
    assert.equal(globalThis.AppState.messages['channel-b'], undefined,
        'nothing is filed under the channel that replaced it');
    assert.equal(globalThis.AppState.channels['server-1'].some((c) => c.id === 'channel-a'), false,
        'the handoff does not resurrect the deleted channel');
    assert.equal(clearReplyCalls, 0, 'the new channel reply is not consumed');
    assert.equal(globalThis.AppState.replyingTo?.id, 'msg-b1');

    // A replay for the deleted channel after the fact is still deduped.
    win.handleNewMessage({ id: 'sent-a', channel_id: 'channel-a', author_id: 'user-1' });
    assert.equal(rowIds('channel-a'), 'sent-a', 'a later replay adds no second row');
});

test('two refused attempts then a successful retry deliver exactly one message', async () => {
    reset();
    globalThis.AppState.replyingTo = { id: 'msg-a1' };

    const first = sendMessage('retry me', 'msg-a1');
    pending[0].resolve({ error: { message: 'boom 1' } });
    assert.equal(await first, null);

    const second = sendMessage('retry me', 'msg-a1');
    pending[1].resolve({ error: { message: 'boom 2' } });
    assert.equal(await second, null);

    assert.equal(toasts.length, 2, 'each refusal is announced once');
    assert.equal(handled.length, 0, 'refused attempts deliver nothing');

    const third = sendMessage('retry me', 'msg-a1');
    pending[2].resolve({ id: 'sent-retry' });
    const result = await third;

    assert.equal(result.channel_id, 'channel-a');
    assert.equal(rowIds('channel-a'), 'sent-retry',
        'exactly one delivery survives the two retries');
    assert.equal(toasts.length, 2, 'the success adds no error toast');
    assert.equal(clearReplyCalls, 1, 'the reply is consumed exactly once');
});

test('retries settling out of order neither duplicate nor reorder the single delivery', async () => {
    reset();
    const first = sendMessage('retry me');
    const second = sendMessage('retry me');
    const third = sendMessage('retry me');

    // The newest attempt succeeds first, then the two older ones fail late.
    pending[2].resolve({ id: 'sent-third' });
    await third;
    pending[1].reject(new Error('late network error'));
    assert.equal(await second, null);
    pending[0].resolve({ error: { message: 'late refusal' } });
    assert.equal(await first, null);

    assert.equal(rowIds('channel-a'), 'sent-third',
        'only the successful attempt is delivered, and once');
    assert.equal(toasts.length, 2, 'the two late failures are each announced once');
    assert.equal(clearReplyCalls, 1);
});
