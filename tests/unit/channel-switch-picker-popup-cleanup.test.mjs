/**
 * Regression: the body-level emoji/sticker pickers and the context menu
 * survived a channel switch within the same server.
 *
 * selectChannel() already dismissed the @mention and slash suggestion
 * popups on a real channel change (their roster/results belonged to the
 * outgoing channel and Enter could still confirm them over the repainted
 * draft), but it left EmojiPicker, StickerPicker and ContextMenu open --
 * unlike the channel-deletion seam (handleChannelDelete), the server-switch
 * seam (_selectServer) and the same-tab account-switch seam
 * (clearInMemoryUserState), which all hide the same five popups.
 *
 * The pickers live at body level outside the composer container, and their
 * callback writes into the single shared textarea selectChannel just
 * repainted with the incoming channel's draft, so a late pick landed in
 * the wrong channel. An open context menu kept handlers bound to the
 * outgoing channel's messages/members over the new channel. Programmatic
 * switches (deep link, popstate, auto-select, notification/bookmark
 * navigation) never fire the document-click dismissal those popups rely
 * on, and hide() is also what cancels a picker's pending lazy-chunk show,
 * so nothing else closed them.
 *
 * Functional: drives the real selectChannel with hide() spies installed on
 * window. Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.history = window.history;
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
globalThis.loadMessages = async () => {};
globalThis.stopTypingIndicator = () => {};
globalThis.PlexiAPI = {
  getChannel: async (id) => ({ id, channel_type: 'text', name: 'chan-b', server_id: '1001' }),
  acknowledgeMessages: async () => ({}),
  setSetting: async () => {},
};
window.showToast = () => {};
window.MobileManager = { updateActiveNav() {} };
window.MessageState = { clearTypingStateForChannel() {} };
window.loadMessages = globalThis.loadMessages;

const { selectChannel } = await import(
  '../../src/js/modules/servers/parts/server-channels-menus.js'
);

const POPUPS = ['EmojiPicker', 'StickerPicker', 'ContextMenu', 'MentionAutocomplete', 'SlashCommands'];

let hides = null;
function installHideSpies() {
  hides = {};
  for (const name of POPUPS) {
    hides[name] = 0;
    window[name] = { hide() { hides[name] += 1; } };
  }
}

function mount() {
  document.body.innerHTML = `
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
  };
  window.AppState = globalThis.AppState;
}

function assertAllHiddenOnce(context) {
  for (const name of POPUPS) {
    assert.equal(hides[name], 1, `${context}: ${name} hidden exactly once`);
  }
}

function assertNoneHidden(context) {
  for (const name of POPUPS) {
    assert.equal(hides[name], 0, `${context}: ${name} left alone`);
  }
}

test('switching channels dismisses pickers, context menu and suggestion popups', async () => {
  mount();
  installHideSpies();
  setupState();

  await selectChannel('chan-b');

  assert.equal(AppState.currentChannel?.id, 'chan-b', 'the new channel is current');
  assertAllHiddenOnce('chan-a -> chan-b');
});

test('re-selecting the current channel leaves the popups alone', async () => {
  mount();
  installHideSpies();
  setupState();

  await selectChannel('chan-a');

  assert.equal(AppState.currentChannel?.id, 'chan-a', 'still on the same channel');
  assertNoneHidden('chan-a -> chan-a');
});

test('a popup whose hide() throws does not block the switch or the other hides', async () => {
  mount();
  installHideSpies();
  window.EmojiPicker = { hide() { hides.EmojiPicker += 1; throw new Error('boom'); } };
  setupState();

  await selectChannel('chan-b');

  assert.equal(AppState.currentChannel?.id, 'chan-b', 'switch completed despite the throwing hide');
  assertAllHiddenOnce('throwing emoji hide on channel switch');
});

// The suggestion popups are dismissed first in selectChannel, before the
// isolated picker/menu/thread block. Their hides were bare (unlike the
// picker hides below them and the account-switch/server-switch seams):
// a throwing mention hide aborted selectChannel() after
// AppState.currentChannel was reassigned and the shared textarea was
// repainted, so the slash popup, emoji/sticker pickers, context menu and
// thread panels all survived over the new channel and the rest of the
// switch (message load, focus sync) never ran.
test('a throwing suggestion-popup hide does not block the channel switch or the other dismissals', async () => {
  mount();
  installHideSpies();
  let threadPanelCloses = 0;
  window.closeThreadPanels = () => { threadPanelCloses += 1; };
  window.MentionAutocomplete = { hide() { hides.MentionAutocomplete += 1; throw new Error('boom'); } };
  setupState();

  await selectChannel('chan-b');

  assert.equal(AppState.currentChannel?.id, 'chan-b', 'switch completed despite the throwing mention hide');
  assertAllHiddenOnce('throwing mention hide on channel switch');
  assert.equal(threadPanelCloses, 1, 'thread panels still closed after the mention hide threw');
});
