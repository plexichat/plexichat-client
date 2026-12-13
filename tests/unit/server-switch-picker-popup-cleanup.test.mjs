/**
 * Regression: body-level popups opened under one server survived a switch
 * to another server (or Home).
 *
 * The channel-deletion fix (handleChannelDelete) and the same-tab
 * account-switch seam (clearInMemoryUserState) hide the emoji/sticker
 * pickers, the context menu and the @mention / slash suggestion popups,
 * because their elements live at body level — outside the composer
 * container a switch hides — and their callbacks/handlers captured the
 * outgoing server/channel context (a picker callback still inserting into
 * the shared composer, a context menu still acting on the old server's
 * messages, mention results still naming the old server's members).
 * _selectServer did none of that: it cleared typing state and swapped
 * AppState.currentServer/currentChannel, but left all five popups open
 * over the new server (or floating over Welcome after switching Home).
 *
 * The thread drawer/pane close fix covered selectChannel and channel
 * deletion, but not this seam: the per-channel thread overlays are also
 * body-level, still target the outgoing channel's thread, and the Home
 * paths here return to Welcome without ever calling selectChannel, so
 * they survived a server switch / Home / DM close exactly like the
 * popups above.
 *
 * Functional: drives the real selectServer with hide() spies installed on
 * window. Scalar assertions only.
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
const { selectServer } = await import(
  '../../src/js/modules/servers/parts/server-list.js'
);
window.selectChannel = async () => {};

const SERVER_A = '1001';
const SERVER_B = '2002';
const POPUPS = ['EmojiPicker', 'StickerPicker', 'ContextMenu', 'MentionAutocomplete', 'SlashCommands'];

let hides = null;
let threadPanelCloses = 0;
function installHideSpies() {
  hides = {};
  threadPanelCloses = 0;
  for (const name of POPUPS) {
    hides[name] = 0;
    window[name] = { hide() { hides[name] += 1; } };
  }
  window.closeThreadPanels = () => { threadPanelCloses += 1; };
}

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

function setupState(currentServer, currentChannel = null) {
  globalThis.AppState = {
    currentUser: { id: 'user-1' },
    currentServer,
    currentChannel,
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

function assertAllHiddenOnce(context) {
  for (const name of POPUPS) {
    assert.equal(hides[name], 1, `${context}: ${name} hidden exactly once`);
  }
  assert.equal(threadPanelCloses, 1, `${context}: thread panels closed exactly once`);
}

function assertNoneHidden(context) {
  for (const name of POPUPS) {
    assert.equal(hides[name], 0, `${context}: ${name} left alone`);
  }
  assert.equal(threadPanelCloses, 0, `${context}: thread panels left alone`);
}

test('switching servers dismisses pickers, context menu and suggestion popups', async () => {
  mount();
  installHideSpies();
  setupState({ id: SERVER_A, name: 'Server A' }, { id: 'old-channel' });

  await selectServer(SERVER_B, false);

  assert.equal(AppState.currentServer?.id, SERVER_B, 'the new server is current');
  assertAllHiddenOnce('server A -> B');
});

test('switching Home dismisses the popups instead of floating them over Welcome', async () => {
  mount();
  installHideSpies();
  setupState({ id: SERVER_B, name: 'Server B' }, { id: 'old-channel' });

  await selectServer('home', false);

  assert.equal(AppState.currentServer, null, 'Home has no current server');
  assertAllHiddenOnce('server B -> home');
});

test('re-selecting the current server leaves the popups alone', async () => {
  mount();
  installHideSpies();
  setupState({ id: SERVER_A, name: 'Server A' }, { id: 'old-channel' });

  await selectServer(SERVER_A, false);

  assert.equal(AppState.currentServer?.id, SERVER_A, 'still on the same server');
  assertNoneHidden('server A -> A');
});

test('closing the open DM via a second Home click dismisses the popups', async () => {
  mount();
  installHideSpies();
  setupState(null, { id: 'dm-1' });

  await selectServer('home', false);

  assert.equal(AppState.currentChannel, null, 'the open DM is closed');
  assertAllHiddenOnce('home close-chat');
});

test('a throwing closeThreadPanels does not block the switch or the other hides', async () => {
  mount();
  installHideSpies();
  window.closeThreadPanels = () => { threadPanelCloses += 1; throw new Error('boom'); };
  setupState({ id: SERVER_B, name: 'Server B' }, { id: 'old-channel' });

  await selectServer('home', false);

  assert.equal(AppState.currentServer, null, 'Home switch completed despite the throwing thread close');
  assertAllHiddenOnce('throwing closeThreadPanels');
});

test('a popup whose hide() throws does not block the switch or the other hides', async () => {
  mount();
  installHideSpies();
  window.EmojiPicker = { hide() { hides.EmojiPicker += 1; throw new Error('boom'); } };
  setupState({ id: SERVER_A, name: 'Server A' });

  await selectServer(SERVER_B, false);

  assert.equal(AppState.currentServer?.id, SERVER_B, 'switch completed despite the throwing hide');
  assertAllHiddenOnce('throwing emoji hide');
});
