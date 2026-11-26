/**
 * The server rail is a navigation: exactly one `.server-item` is current at a
 * time, marked with the `.active` class. That visual-only state left screen
 * reader users with no way to tell which server/channel list they were in.
 *
 * Assertions are scalar / boolean only (attribute strings and class flags),
 * with no happy-dom DOM deep-diff. The rendered rail and the click-to-switch
 * navigation path must both keep aria-current on the active item.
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
globalThis.autoOpenLastChat = async () => {};
globalThis.renderSkeletonChannels = () => '';
globalThis.loadMessages = async () => {};
globalThis.PlexiAPI = {
  getMyPermissions: async () => ({}),
  setSetting: async () => ({}),
  acknowledgeMessages: async () => ({}),
  getServerChannels: async () => [],
};
window.showToast = () => {};
window.hasPermission = () => false;
window.MobileManager = { updateActiveNav() {} };
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;
window.MessageState = { clearAllTypingState() {} };

await import('../../src/js/ui/dom-loading.js');
const { renderServerList, selectServer } = await import(
  '../../src/js/modules/servers/parts/server-list.js'
);

const SERVER_A = '1001';
const SERVER_B = '2002';

function mount() {
  document.body.innerHTML = `
    <div id="server-list">
      <div class="server-item home" data-server="home"></div>
      <div class="server-item" data-server-id="${SERVER_A}"></div>
      <div class="server-item" data-server-id="${SERVER_B}"></div>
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

test('rendered server rail marks the active item with aria-current and moves it on navigation', async () => {
  mount();
  setupState(null); // home is current
  await renderServerList();

  assert.equal(home().classList.contains('active'), true, 'home is visually active');
  assert.equal(home().getAttribute('aria-current'), 'page', 'active home item exposes aria-current=page');
  assert.equal(item(SERVER_A).getAttribute('aria-current'), null, 'inactive server has no aria-current');
  assert.equal(item(SERVER_B).getAttribute('aria-current'), null, 'inactive server has no aria-current');

  // Simulate navigation to Server A and re-render the rail.
  globalThis.AppState.currentServer = { id: SERVER_A, name: 'Server A' };
  await renderServerList();

  assert.equal(item(SERVER_A).classList.contains('active'), true, 'Server A is visually active');
  assert.equal(item(SERVER_A).getAttribute('aria-current'), 'page', 'Server A exposes aria-current after navigation');
  assert.equal(home().getAttribute('aria-current'), null, 'home loses aria-current after navigation');
  assert.equal(item(SERVER_B).getAttribute('aria-current'), null, 'other server stays without aria-current');
});

test('clicking a server moves aria-current to the newly active rail item', async () => {
  mount();
  setupState({ id: SERVER_A, name: 'Server A' });
  await renderServerList();
  assert.equal(item(SERVER_A).getAttribute('aria-current'), 'page', 'Server A starts current');

  await selectServer(SERVER_B, false);

  assert.equal(item(SERVER_B).classList.contains('active'), true, 'Server B is visually active after switch');
  assert.equal(item(SERVER_B).getAttribute('aria-current'), 'page', 'Server B is the current item after switch');
  assert.equal(item(SERVER_A).getAttribute('aria-current'), null, 'Server A is no longer current after switch');
  assert.equal(home().getAttribute('aria-current'), null, 'home is not current after switch');
});
