/**
 * Regression: selecting a server from the rail left its unread activity dot
 * behind. renderServerList() and markServerActivity() both treat the current
 * server as read -- they remove `has-activity`, the `.activity-dot` child and
 * the shared serverActivity entry -- but the direct switch path (_selectServer)
 * only toggled `.active` / aria-current. A server clicked or activated from the
 * keyboard therefore stayed visually "unread" (and kept its map marker) until
 * an unrelated unread event happened to re-render the rail.
 *
 * Assertions are scalar / attribute facts (class flags, child presence, map
 * membership) with no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.history = { pushState() {} };
globalThis.getCachedChannels = async () => [];
globalThis.cacheChannels = async () => {};
globalThis.loadMembers = async () => {};
globalThis.loadFriendsList = async () => {};
globalThis.autoOpenLastChat = async () => {};
globalThis.renderSkeletonChannels = () => '';
globalThis.loadMessages = async () => {};
globalThis.PlexiAPI = {
  getMyPermissions: async () => ({}),
  getServerChannels: async () => [],
};
window.showToast = () => {};
window.hasPermission = () => false;
window.MobileManager = { updateActiveNav() {} };
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;
window.MessageState = { clearAllTypingState() {} };

await import('../../src/js/ui/dom-loading.js');
const { selectServer, serverActivity } = await import(
  '../../src/js/modules/servers/parts/server-list.js'
);
window.selectChannel = async () => {};

const SERVER_A = '1001';
const SERVER_B = '2002';

function mount() {
  document.body.innerHTML = `
    <div id="server-list">
      <div class="server-item home has-activity" data-server="home">
        <div class="activity-dot" role="img" aria-label="Unread direct message"></div>
      </div>
      <div class="server-item has-activity" data-server-id="${SERVER_A}">
        <div class="activity-dot" role="img" aria-label="Unread messages"></div>
      </div>
      <div class="server-item has-activity" data-server-id="${SERVER_B}">
        <div class="activity-dot" role="img" aria-label="Unread messages"></div>
      </div>
    </div>
    <div id="channel-header"><h2>Server</h2></div>
    <div id="channel-list"></div>
    <div id="members-sidebar"><div id="members-sidebar-subtitle"></div></div>
    <button id="server-settings-btn"></button>
    <button id="add-dm-btn"></button>
    <button id="channel-header-menu-btn"></button>
    <button id="mobile-members-btn"></button>
    <div id="content-title"></div>
    <div id="content-subtitle"></div>
    <div id="welcome-screen"></div>
    <div id="messages-list"></div>
    <div id="message-input-container"></div>
  `;
}

function setupState(currentServer) {
  globalThis.AppState = {
    currentUser: { id: 'user-1' },
    currentServer,
    currentChannel: null,
    servers: [
      { id: SERVER_A, name: 'Server A', owner_id: 'other', description: '' },
      { id: SERVER_B, name: 'Server B', owner_id: 'other', description: '' },
    ],
    channels: {},
    members: {},
    permissions: {},
    messages: {},
    unreadCounts: {},
  };
  window.AppState = globalThis.AppState;
}

const item = (id) => document.querySelector(`[data-server-id="${id}"]`);
const home = () => document.querySelector('.server-item.home');

test('switching to a server clears its unread dot and activity marker', async () => {
  mount();
  setupState({ id: SERVER_A, name: 'Server A' });
  serverActivity.clear();
  serverActivity.set(SERVER_B, true);
  serverActivity.set(SERVER_A, true);

  await selectServer(SERVER_B, false);

  assert.equal(item(SERVER_B).classList.contains('active'), true, 'selected server is active');
  assert.equal(item(SERVER_B).classList.contains('has-activity'), false,
    'the active server no longer carries the unread class');
  assert.equal(item(SERVER_B).querySelector('.activity-dot'), null,
    'the active server no longer renders an unread dot');
  assert.equal(serverActivity.has(SERVER_B), false,
    'the shared activity map drops the active server');
  assert.equal(item(SERVER_A).classList.contains('has-activity'), true,
    'a server that was not selected keeps its unread cue');
  assert.equal(item(SERVER_A).querySelector('.activity-dot') !== null, true,
    'a server that was not selected keeps its unread dot');
});

test('returning Home clears the direct-message activity dot', async () => {
  mount();
  setupState({ id: SERVER_B, name: 'Server B' });
  serverActivity.clear();

  await selectServer('home', false);

  assert.equal(home().classList.contains('active'), true, 'Home is active');
  assert.equal(home().classList.contains('has-activity'), false,
    'the active Home tile no longer carries the unread class');
  assert.equal(home().querySelector('.activity-dot'), null,
    'the active Home tile no longer renders a DM unread dot');
});
