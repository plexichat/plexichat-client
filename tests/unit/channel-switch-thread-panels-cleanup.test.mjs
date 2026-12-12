/**
 * Regression: the per-channel thread drawer and threads pane survived a
 * channel switch.
 *
 * selectChannel() dismisses the suggestion popups, the emoji/sticker
 * pickers and the context menu on a real channel change, but left the
 * thread overlays open. Both are appended to .app-container outside the
 * messages container the switch repaints, and both are bound to the
 * outgoing channel: the pane lists that channel's threads (while its
 * create button would create in the incoming channel), and the drawer
 * reply composer / join / archive actions still target _activeThreadId,
 * a thread of a message in the channel just left. Programmatic switches
 * (deep link, popstate, notification/bookmark navigation) never fire the
 * click/Escape dismissal these panels rely on.
 *
 * Functional: opens the real drawer and pane in chan-a, then drives the
 * real selectChannel. Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.history = window.history;
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.loadMessages = async () => {};
globalThis.stopTypingIndicator = () => {};
globalThis.PlexiAPI = {
  getChannel: async (id) => ({ id, channel_type: 'text', name: 'chan-b', server_id: '1001' }),
  acknowledgeMessages: async () => ({}),
  setSetting: async () => {},
  listChannelThreads: async (id) => [{ id: 'thread-a1', name: `Threads of ${id}`, message_count: 1 }],
  getThread: async () => ({ name: 'Alpha thread' }),
  getThreadMessages: async () => ({ messages: [] }),
};
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = () => {};
window.MobileManager = { updateActiveNav() {} };
window.MessageState = { clearTypingStateForChannel() {} };
window.loadMessages = globalThis.loadMessages;

const { openThread, showThreadsPane, getThreadCacheStats } = await import(
  '../../src/js/features/thread.js'
);
const { selectChannel } = await import(
  '../../src/js/modules/servers/parts/server-channels-menus.js'
);
const realCloseThreadPanels = window.closeThreadPanels;

function mount() {
  document.body.innerHTML = `
    <div class="app-container"></div>
    <div id="channel-list">
      <div class="channel-item" data-channel-id="chan-a"></div>
      <div class="channel-item" data-channel-id="chan-b"></div>
    </div>
    <div id="content-title"></div>
    <div id="content-subtitle"></div>
    <div id="mobile-members-btn"></div>
    <div id="welcome-screen"></div>
    <div id="messages-list"></div>
    <div id="message-input-container">
      <textarea id="message-input"></textarea>
    </div>
    <form id="message-form"></form>
  `;
}

function setupState() {
  globalThis.AppState = {
    currentUser: { id: 'user-1' },
    currentServer: { id: '1001', name: 'Server A' },
    currentChannel: { id: 'chan-a', channel_type: 'text', name: 'chan-a', server_id: '1001' },
    channels: {
      '1001': [
        { id: 'chan-a', channel_type: 'text', name: 'chan-a', server_id: '1001' },
        { id: 'chan-b', channel_type: 'text', name: 'chan-b', server_id: '1001' },
      ],
    },
    servers: [{ id: '1001', name: 'Server A' }],
    members: {},
    permissions: {},
    messages: {},
    unreadCounts: {},
    editingMessage: null,
    threads: {},
  };
  window.AppState = globalThis.AppState;
  window.closeThreadPanels = realCloseThreadPanels;
}

async function openBothPanels() {
  await showThreadsPane();
  await openThread('thread-a1');
}

const drawerOpen = () => document.getElementById('thread-drawer')?.classList.contains('open') === true;
const paneOpen = () => document.getElementById('threads-pane')?.classList.contains('open') === true;

test('switching channels closes the thread drawer and pane bound to the old channel', async () => {
  mount();
  setupState();
  await openBothPanels();
  assert.equal(paneOpen(), true, 'threads pane open in chan-a');
  assert.equal(drawerOpen(), true, 'thread drawer open in chan-a');
  assert.equal(getThreadCacheStats().activeThreadId, 'thread-a1', 'drawer bound to chan-a thread');

  await selectChannel('chan-b');

  assert.equal(AppState.currentChannel?.id, 'chan-b', 'the new channel is current');
  assert.equal(drawerOpen(), false, 'thread drawer closed on channel switch');
  assert.equal(paneOpen(), false, 'threads pane closed on channel switch');
  assert.equal(getThreadCacheStats().activeThreadId, null, 'no active thread carried into chan-b');
});

test('re-selecting the current channel leaves the thread panels open', async () => {
  mount();
  setupState();
  await openBothPanels();
  assert.equal(drawerOpen(), true, 'thread drawer open before same-channel reselect');

  await selectChannel('chan-a');

  assert.equal(AppState.currentChannel?.id, 'chan-a', 'still on the same channel');
  assert.equal(drawerOpen(), true, 'thread drawer left alone on same-channel reselect');
  assert.equal(paneOpen(), true, 'threads pane left alone on same-channel reselect');
});

test('a throwing closeThreadPanels does not block the switch', async () => {
  mount();
  setupState();
  await openBothPanels();
  let calls = 0;
  window.closeThreadPanels = () => { calls += 1; throw new Error('boom'); };

  await selectChannel('chan-b');

  assert.equal(AppState.currentChannel?.id, 'chan-b', 'switch completed despite the throwing close');
  assert.equal(calls, 1, 'thread-panel close attempted exactly once');
});
