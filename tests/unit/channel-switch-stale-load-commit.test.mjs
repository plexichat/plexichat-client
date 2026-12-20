/**
 * Rapid channel switching: selectChannel() awaits PlexiAPI.getChannel() when
 * the target is not already in AppState.channels (every DM at Home, and any
 * channel not yet loaded). Two switches started A -> B while B's fetch is in
 * flight can resolve out of order; without a selection generation the slower
 * B response repaints B's draft/title/currentChannel over the C the user
 * actually selected last.
 *
 * Functional: drives the real selectChannel with a deferred getChannel.
 * Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

let resolveB;
const pendingB = new Promise((resolve) => { resolveB = resolve; });

globalThis.PlexiAPI = {
  getChannel: (id) => (String(id) === 'chan-b'
    ? pendingB
    : { id, channel_type: 'text', name: String(id), server_id: '1001' }),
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
const { saveDraft } = await import('../../src/js/app/composer-drafts.js');

function mount() {
  document.body.innerHTML = `
    <div id="channel-list">
      <div class="channel-item" data-channel-id="chan-a"></div>
      <div class="channel-item" data-channel-id="chan-b"></div>
      <div class="channel-item" data-channel-id="chan-c"></div>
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
      '1001': [{ id: 'chan-a', channel_type: 'text', name: 'chan-a', server_id: '1001' }],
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

test('a slow channel fetch cannot commit over a newer selection', async () => {
  mount();
  setupState();
  saveDraft('chan-a', 'draft-a');
  saveDraft('chan-b', 'draft-b');
  saveDraft('chan-c', 'draft-c');
  document.getElementById('message-input').value = 'draft-a';

  // First switch to B starts and stays suspended on its getChannel.
  const slowSwitch = selectChannel('chan-b');
  // The user switches again to C, whose fetch resolves immediately.
  await selectChannel('chan-c');

  assert.equal(globalThis.AppState.currentChannel?.id, 'chan-c', 'setup: C is selected');

  // B's response finally arrives.
  resolveB({ id: 'chan-b', channel_type: 'text', name: 'chan-b', server_id: '1001' });
  await slowSwitch;

  assert.equal(
    globalThis.AppState.currentChannel?.id,
    'chan-c',
    'the superseded channel does not become current again',
  );
  assert.equal(
    document.getElementById('message-input').value,
    'draft-c',
    'the superseded fetch does not repaint the composer with its own draft',
  );
  assert.equal(
    document.getElementById('content-title').textContent,
    '#chan-c',
    'the header still names the channel the user selected last',
  );
});

test('the twin selectChannel in modules/servers/channels.js carries the same guard', () => {
  const twin = fs.readFileSync(
    new URL('../../src/js/modules/servers/channels.js', import.meta.url),
    'utf8',
  );
  assert.match(twin, /selectionGeneration !== channelSelectionGeneration/);
});
