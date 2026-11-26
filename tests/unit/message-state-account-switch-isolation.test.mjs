// The in-memory message cache and its per-channel request memos are keyed by
// channel id alone. Two accounts can be members of the same channel, and a
// same-tab account switch does not reload this module, so without an explicit
// scope check user A's message bodies, fetch timestamps and in-flight promises
// are handed to user B under the identical channel id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const CHANNEL = 'shared-channel';

function message(id, author, text, seq) {
    return { id, channel_id: CHANNEL, author_id: author, content: text, created_at: seq };
}

/**
 * Flip the signed-in identity on the SAME AppState object, as a same-tab
 * account switch does (loadCurrentUser only assigns AppState.currentUser).
 * All channel-keyed maps therefore still hold the previous account's data.
 */
let state;
function signInAs(userId) {
    if (!state) {
        state = {
            currentUser: null,
            currentChannel: { id: CHANNEL },
            messages: {},
            unreadCounts: {},
            typingUsers: {},
            lastRead: {},
            relationships: [],
            members: {},
            messagingSettings: {},
        };
        globalThis.AppState = state;
        window.AppState = state;
    }
    state.currentUser = userId == null ? null : { id: userId };
    return state;
}

let fetchImpl = async () => [];
globalThis.PlexiAPI = { getMessages: (...args) => fetchImpl(...args) };
globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};
window.clearChannelMessages = globalThis.clearChannelMessages;
window.decryptChannelMessageContent = undefined;

test('switching accounts drops stale message bodies before the first paint', async () => {
    const stateA = signInAs('user-a');
    fetchImpl = async () => [message('a-secret', 'alice', 'alice private body', 1)];

    await MessageState.loadMessages(CHANNEL, () => {}, () => {});

    // Pre-condition: user A really did warm every channel-keyed cache.
    assert.equal(stateA.messages[CHANNEL].some((m) => m.id === 'a-secret'), true);
    assert.equal(Object.prototype.hasOwnProperty.call(MessageState.messagesFetchedAt, CHANNEL), true);

    // Same tab, same channel id, different signed-in account.
    const stateB = signInAs('user-b');
    let fetchMemoAtRequestTime = 'not-observed';
    fetchImpl = async () => {
        fetchMemoAtRequestTime = MessageState.messagesFetchedAt[CHANNEL];
        return [message('b-only', 'bob', 'bob body', 2)];
    };

    const paints = [];
    const paintedIds = (cid) => {
        paints.push((globalThis.AppState.messages[cid] || []).map((m) => m.id).join(','));
    };
    await MessageState.loadMessages(CHANNEL, paintedIds, () => {});

    assert.equal(paints.length > 0, true, 'the load really painted');
    assert.equal(paints[0].includes('a-secret'), false, 'no stale account body on first paint');
    assert.equal(fetchMemoAtRequestTime === undefined, true, 'A fetch timestamp not reused for B');
    assert.equal(stateB.messages[CHANNEL].some((m) => m.id === 'a-secret'), false);
    assert.equal(stateB.messages[CHANNEL].some((m) => m.id === 'b-only'), true);
});

test('an in-flight response from the old account is not delivered to the new one', async () => {
    signInAs('user-a');
    let settleA;
    fetchImpl = () => new Promise((resolve) => { settleA = resolve; });

    const pendingA = MessageState._fetchAndStore(CHANNEL);
    assert.equal(MessageState._inflight[CHANNEL] !== undefined, true, 'A request is in flight');

    // Switch accounts before A's GET settles.
    const stateB = signInAs('user-b');
    fetchImpl = async () => [message('b-only', 'bob', 'bob body', 3)];
    const resultB = await MessageState._fetchAndStore(CHANNEL);

    assert.equal(Array.isArray(resultB), true);
    assert.equal(resultB.some((m) => m.id === 'b-only'), true, 'B got its own fetch');
    assert.equal(resultB.some((m) => m.id === 'a-secret'), false, 'B did not receive A promise');

    // A's late response must not be written into B's in-memory cache either.
    settleA([message('a-secret', 'alice', 'alice private body', 1)]);
    const resultA = await pendingA;
    assert.equal(resultA === null, true, 'stale response is discarded');
    assert.equal(stateB.messages[CHANNEL].some((m) => m.id === 'a-secret'), false);
    assert.equal(stateB.messages[CHANNEL].some((m) => m.id === 'b-only'), true);
});

test('a repeated load for the same account keeps its cached messages', async () => {
    const state = signInAs('user-stable');
    fetchImpl = async () => [message('stable-1', 'user-stable', 'own body', 4)];
    await MessageState.loadMessages(CHANNEL, () => {}, () => {});

    const before = state.messages[CHANNEL].length;
    await MessageState.loadMessages(CHANNEL, () => {}, () => {});

    assert.equal(state.messages[CHANNEL].length === before, true, 'no cross-account eviction for one account');
    assert.equal(state.messages[CHANNEL][0].id === 'stable-1', true);
});
