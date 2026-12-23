// Regression: queued composer attachments leaked across channels.
//
// The shell shares one composer (and one AppState.pendingAttachments queue)
// across every channel. selectChannel swapped the draft text but left the
// attachment queue alone, so a file picked in channel A stayed previewed
// after switching to channel B -- and the next send in B uploaded A's file
// into B. The queue must follow its channel: parked on the way out, restored
// on the way back, and never visible from another channel.
//
// Functional: drives the real selectChannel with a happy-dom shell.
// Scalar/attribute assertions only.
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
  getChannel: async (id) => ({ id, channel_type: 'text', name: String(id), server_id: '1001' }),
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
const { renderAttachmentPreviews, clearAttachmentScopes, clearAttachmentPreviews } = await import(
  '../../src/js/app/attachments.js'
);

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
    pendingAttachments: [],
  };
  window.AppState = globalThis.AppState;
}

const fileA = { name: 'a.txt', size: 10, type: 'text/plain' };
const fileB = { name: 'b.txt', size: 20, type: 'text/plain' };

function previewCount() {
  return document.querySelectorAll('.attachment-preview-item').length;
}

test('queued attachments follow their channel across a switch', async () => {
  mount();
  setupState();

  // The reader picks a file in channel A.
  AppState.pendingAttachments = [fileA];
  renderAttachmentPreviews();
  assert.equal(previewCount(), 1, 'setup: A shows its queued file');

  // Switching to B must not carry A's file into B's composer.
  await selectChannel('chan-b');
  assert.deepEqual(AppState.pendingAttachments, [], 'B inherits no queued file from A');
  assert.equal(previewCount(), 0, 'B paints no preview chip for A\'s file');

  // A file picked in B is B's, not A's.
  AppState.pendingAttachments.push(fileB);
  renderAttachmentPreviews();
  assert.equal(previewCount(), 1, 'setup: B shows its own queued file');

  // Returning to A restores exactly A's queue, not B's.
  await selectChannel('chan-a');
  assert.deepEqual(AppState.pendingAttachments, [fileA], 'A gets its own queued file back');
  assert.equal(previewCount(), 1, 'A repaints its preview chip');

  // And B still owns its file when visited again.
  await selectChannel('chan-b');
  assert.deepEqual(AppState.pendingAttachments, [fileB], 'B keeps its own queued file');
});

test('re-selecting a channel while its fetch is still pending keeps queues apart', async () => {
  mount();
  setupState();
  clearAttachmentPreviews();
  clearAttachmentScopes();
  // chan-a is not loaded yet, so selecting it awaits getChannel.
  AppState.channels['1001'] = AppState.channels['1001'].filter((c) => c.id !== 'chan-a');
  AppState.currentChannel = { id: 'chan-b', channel_type: 'text', name: 'chan-b', server_id: '1001' };
  AppState.pendingAttachments = [fileB];
  renderAttachmentPreviews();
  await selectChannel('chan-b'); // the queue is now owned by B
  AppState.pendingAttachments = [fileB];

  let resolveFetch;
  const pendingFetch = new Promise((resolve) => { resolveFetch = resolve; });
  const realGetChannel = PlexiAPI.getChannel;
  PlexiAPI.getChannel = (id) => (String(id) === 'chan-a'
    ? pendingFetch
    : realGetChannel(id));

  // A is selected twice before its first fetch commits: the composer already
  // belongs to A after the first call even though currentChannel is still B.
  const first = selectChannel('chan-a');
  const second = selectChannel('chan-a');
  resolveFetch({ id: 'chan-a', channel_type: 'text', name: 'chan-a', server_id: '1001' });
  await first;
  await second;
  PlexiAPI.getChannel = realGetChannel;

  assert.equal(AppState.currentChannel?.id, 'chan-a', 'setup: A is selected');
  AppState.pendingAttachments = [fileA];
  renderAttachmentPreviews();

  // Going back to B must restore B's own queue, not A's file parked under B
  // by the stale outgoing id of the re-selection.
  await selectChannel('chan-b');
  assert.deepEqual(AppState.pendingAttachments, [fileB], 'B is not corrupted by the pending re-selection');
});
