// Channel-switch scroll position: switching away from a channel and coming
// back must restore the reader's previous scroll offset instead of always
// jumping to the bottom of the shared message list. The offset memory must be
// scoped to the signed-in account so a same-tab account switch can never apply
// one account's offset to another account's channel.
//
// Scalar/boolean assertions only; the DOM is a plain object stub.
import test from 'node:test';
import assert from 'node:assert/strict';

// --- Minimal environment ---------------------------------------------------
const container = { scrollTop: 0, scrollHeight: 5000, clientHeight: 500 };
const list = {
    closest: () => container,
    parentElement: container,
};
const documentStub = { getElementById: (id) => (id === 'messages-list' ? list : null) };

globalThis.window = {};
globalThis.document = documentStub;

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: 'A' },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    lastRead: {},
    relationships: [],
    members: {},
    messagingSettings: {},
};
globalThis.AppState = state;
globalThis.window.AppState = state;

let nextId = 0;
globalThis.PlexiAPI = {
    getMessages: () => Promise.resolve([
        { id: 'm' + (++nextId), author_id: 'x', content: 'body', created_at: nextId },
    ]),
};
globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

const renderCb = (cid) => { list.dataset = { renderedChannel: String(cid) }; };
const scrollCalls = [];
const scrollCb = (arg) => { scrollCalls.push(arg); };

async function open(cid) {
    scrollCalls.length = 0;
    state.currentChannel = { id: cid };
    await MessageState.loadMessages(cid, renderCb, scrollCb);
    return scrollCalls[scrollCalls.length - 1];
}

test('returning to a previously viewed channel restores its scroll offset, not the bottom', async () => {
    // First visit to A: no saved offset, so the list pins to the bottom.
    assert.equal(await open('A'), true, 'first visit to A scrolls to bottom');

    // Reader scrolls up in A, then leaves for B.
    container.scrollTop = 640;
    assert.equal(await open('B'), true, 'first visit to B scrolls to bottom');

    // Reader scrolls somewhere in B, then returns to A.
    container.scrollTop = 120;
    const restored = await open('A');
    assert.equal(
        typeof restored === 'number' && restored === 640,
        true,
        'returning to A restores the 640px offset captured when leaving it',
    );
});

test('an account switch drops the previous account\'s per-channel scroll offsets', async () => {
    // user-1 had a saved offset for A from the test above.
    state.currentUser = { id: 'user-2' };
    const afterSwitch = await open('A');
    assert.equal(
        afterSwitch === true,
        true,
        'a different account must not inherit the old account\'s saved offset',
    );
});

test('a same-frame switch does not record another channel\'s offset for the restored channel', async () => {
    // Fresh account scope: the offsets captured by the tests above must not
    // leak into this scenario.
    state.currentUser = { id: 'user-3' };

    // Visit Y, leave it mid-list: Y now has a saved offset of 300.
    assert.equal(await open('Y'), true, 'first visit to Y scrolls to bottom');
    container.scrollTop = 300;
    assert.equal(await open('X'), true, 'first visit to X scrolls to bottom');

    // The reader scrolls X to 777, then reopens Y. Y has messages in memory,
    // so it paints synchronously and queues its 300px restore for the next
    // frame -- the DOM still shows X's 777 until that frame lands.
    container.scrollTop = 777;
    state.messages.Y = [{ id: 'y1', author_id: 'x', content: 'body', created_at: 1 }];
    const backToY = open('Y');
    const immediatelyToZ = open('Z');
    await Promise.all([backToY, immediatelyToZ]);

    // Opening yet another channel right away must not have stored X's 777 as
    // Y's position: the restore queued for Y is Y's real offset.
    const again = await open('Y');
    assert.equal(again, 300, 'Y keeps its own offset, not the one still on screen');
});

test('the scroll bridge applies a numeric offset instead of pinning to the bottom', async () => {
    globalThis.requestAnimationFrame = (fn) => { fn(); };
    await import('../../src/js/modules/messages/message-scroller.js');
    const scroller = window.MessageScroller;
    assert.equal(typeof scroller.scrollToBottom === 'function', true, 'scroller exposes scrollToBottom');

    container.scrollTop = 0;
    scroller.scrollToBottom(640);
    assert.equal(container.scrollTop === 640, true, 'a numeric argument restores the saved offset');
});
