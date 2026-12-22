// Channel-switch virtual mount: when the outgoing scroll offset is far from
// the incoming channel's restore target, the list used to mount the window
// from the outgoing offset and mount it AGAIN once the restored scroll event
// landed (two row builds for one switch). The restore target is known before
// the first paint, so the first window must already be the target window.
//
// Drives the real MessageState -> MessageUI -> MessageVirtualList ->
// MessageScroller path against happy-dom and counts row builds.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Collect animation frames instead of running them: the scroll restore is
// applied explicitly so the test can observe the scroll event it causes.
const frameCbs = [];
globalThis.requestAnimationFrame = (cb) => { frameCbs.push(cb); return frameCbs.length; };
window.requestAnimationFrame = globalThis.requestAnimationFrame;
const flushFrames = () => { while (frameCbs.length) frameCbs.shift()(); };

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
window.ResizeObserver = globalThis.ResizeObserver;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
globalThis.formatTimestamp = () => '12:00';
globalThis.getAvatarInitials = (n) => String(n || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = () => {};
window.setupMessageEventHandlers = () => {};
globalThis.MessageParser = { renderMessageContent: (c) => String(c ?? '') };

await import('../../src/js/modules/messages/message-virtual-list.js');
await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
await import('../../src/js/modules/messages/message-scroller.js');

const VirtualList = window.MessageVirtualList;
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;
const MessageScroller = window.MessageScroller;

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: 'A' },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: { compact_messages_enabled: false, read_receipts_enabled: true },
    currentServer: { id: 'srv' },
    relationships: [],
    members: { srv: [] },
};
globalThis.AppState = state;
window.AppState = state;
window.getAuthorPresence = () => 'online';
globalThis.PlexiAPI = {
    // A macrotask keeps the revalidation repaint after the restore frame,
    // matching the browser order (network response lands after the rAF).
    getMessages: (cid) => new Promise((resolve) => {
        setTimeout(() => resolve(state.messages[cid] || []), 0);
    }),
    acknowledgeMessages: () => Promise.resolve(),
};
globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};

const container = document.createElement('div');
container.className = 'messages-container';
Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true });
container.scrollTop = 0;
const list = document.createElement('div');
list.id = 'messages-list';
container.appendChild(list);
document.body.appendChild(container);

// Count row builds (MessageVirtualList calls createMessageElement once per
// mounted row) and capture the restore target handed to each render.
let builds = 0;
let renderTargets = [];
const realCreate = MessageUI.createMessageElement.bind(MessageUI);
MessageUI.createMessageElement = (...args) => { builds += 1; return realCreate(...args); };

// Pin the account scope before seeding: the first load otherwise wipes the
// in-memory channels as it reconciles from "not yet seen" to user-1.
MessageState._syncAccountScope();

const makeMessages = (channel, count) => Array.from({ length: count }, (_, i) => ({
    id: `${channel}-${i}`,
    channel_id: channel,
    author_id: 'user-2',
    author_username: 'ana',
    content: `message ${i}`,
    created_at: 1000 + i,
}));
state.messages.A = makeMessages('A', 400);
state.messages.B = makeMessages('B', 400);

const handlers = { setupMessageEventHandlers: () => {} };
const renderCb = (id, force, target) => {
    renderTargets.push(target);
    return MessageUI.renderMessages(id, handlers, force, target);
};
const scrollCb = (arg) => MessageScroller.scrollToBottom(arg);

async function open(channelId) {
    state.currentChannel = { id: channelId };
    const pending = MessageState.loadMessages(channelId, renderCb, scrollCb);
    // Apply the queued restore and fire the scroll event it causes before the
    // (macrotask) network revalidation repaints, matching browser order.
    Promise.resolve().then(() => {
        flushFrames();
        VirtualList.updateFromList(list);
    });
    await pending;
    flushFrames();
}

// Leave A at 640px and B at 32000px so the next switch is a far restore.
async function prime() {
    MessageState._scrollPositions = {};
    MessageState._activeChannelId = null;
    MessageState._pendingScrollRestore = null;
    MessageUI._lastRenderTime = 0;
    MessageUI._lastRenderedChannelId = null;
    container.scrollTop = 0;
    list.innerHTML = '';
    VirtualList.clear(list);
    await open('A');
    container.scrollTop = 640;
    await open('B');
    container.scrollTop = 32000;
    builds = 0;
    renderTargets = [];
}

test('a bottom -> top switch mounts the restored window once', async () => {
    await prime();
    await open('A'); // restores A's 640 from the outgoing 32000

    const expected = VirtualList.computeWindow(400, { scrollTop: 640, clientHeight: 600 });
    assert.equal(renderTargets[0], 640, 'the first render receives the restore target');
    assert.equal(builds, expected.renderCount,
        `one mount (${expected.renderCount} rows), not the outgoing window plus the target`);
    assert.deepEqual(
        [list._virtual.window.startIndex, list._virtual.window.endIndex],
        [expected.startIndex, expected.endIndex],
        'the mounted window is the target window',
    );
    assert.equal(VirtualList.updateFromList(list).changed, false,
        'the restored scroll event does not rebuild the window');
});

test('a top -> bottom switch mounts the restored window once', async () => {
    await prime();
    await open('A'); // settle A back at 640
    builds = 0;
    renderTargets = [];
    await open('B'); // restores B's 32000 from the outgoing 640

    const expected = VirtualList.computeWindow(400, { scrollTop: 32000, clientHeight: 600 });
    assert.equal(renderTargets[0], 32000, 'the first render receives the restore target');
    assert.equal(builds, expected.renderCount,
        `one mount (${expected.renderCount} rows), not the outgoing window plus the target`);
    assert.deepEqual(
        [list._virtual.window.startIndex, list._virtual.window.endIndex],
        [expected.startIndex, expected.endIndex],
        'the mounted window is the target window',
    );
    assert.equal(VirtualList.updateFromList(list).changed, false,
        'the restored scroll event does not rebuild the window');
});
