/**
 * Regression: the body-level emoji/sticker pickers and context menu survived
 * switching to Personal Notes via its local-storage fallback.
 *
 * openPersonalNotes() has two paths. The cloud path goes through
 * selectChannel(), which on a real channel change dismisses the
 * mention/slash popups, the emoji/sticker pickers, the context menu and the
 * thread panels (src/js/modules/servers/parts/server-channels-menus.js).
 * The local fallback assigns AppState.currentChannel directly (bypassing
 * selectChannel); it dismissed the mention/slash popups and, since the
 * thread-panel fix, the thread drawer/pane — but left the emoji/sticker
 * pickers and the context menu open. Both pickers live outside the
 * composer container and their callbacks still write into the shared
 * textarea repainted for Personal Notes; a context menu keeps handlers for
 * the outgoing channel's messages. Mirrors the selectChannel /
 * _selectServer / channel-delete dismissal sets elsewhere.
 *
 * Functional: drives the real openPersonalNotes() with the notes
 * endpoint refusing, spying on the picker/menu/thread seams. Scalar
 * assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.history = window.history;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.formatTimestamp = () => 'just now';
globalThis.getAvatarColor = () => '#123456';
globalThis.PlexiAPI = {
  // Notes endpoint refuses: forces the local-storage fallback path.
  request: async () => ({ error: { message: 'no notes endpoint' } }),
  getSetting: async () => ({ value: null }),
  setSetting: async () => ({}),
};
window.PlexiAPI = globalThis.PlexiAPI;

let emojiHides = 0;
let stickerHides = 0;
let contextMenuHides = 0;
let threadPanelCloses = 0;
let mentionHides = 0;
let slashHides = 0;
function installSpies() {
  emojiHides = 0;
  stickerHides = 0;
  contextMenuHides = 0;
  threadPanelCloses = 0;
  mentionHides = 0;
  slashHides = 0;
  window.EmojiPicker = { hide() { emojiHides += 1; } };
  window.StickerPicker = { hide() { stickerHides += 1; } };
  window.ContextMenu = { hide() { contextMenuHides += 1; } };
  window.closeThreadPanels = () => { threadPanelCloses += 1; };
  window.MentionAutocomplete = { hide() { mentionHides += 1; } };
  window.SlashCommands = { hide() { slashHides += 1; } };
}

function mount() {
  document.body.innerHTML = `
    <div id="content-title"></div>
    <div id="welcome-screen"></div>
    <div id="messages-list"></div>
    <div id="message-input-container"></div>
    <div id="members-sidebar"></div>
  `;
}

function setupState(currentChannelId) {
  globalThis.AppState = {
    currentUser: { id: '1', username: 'me' },
    currentServer: { id: '1001', name: 'Server A' },
    currentChannel: { id: currentChannelId, channel_type: 'text', name: currentChannelId },
  };
  window.AppState = globalThis.AppState;
}

// Cache-busted import per test: the notes module keeps the loaded flag
// and cache in private state, and cloud.js resolves its helpers as
// bare globals (as friends/index.js installs them in the real app).
let importTag = 0;
async function freshModule() {
  importTag += 1;
  const mod = await import(`../../src/js/friends/notes/index.js?v=picker-dismissal-${importTag}`);
  for (const name of ['isPersonalNotesLoaded', 'setPersonalNotesLoaded', 'getPersonalNotes', 'savePersonalNotes']) {
    globalThis[name] = mod[name];
  }
  window.isPersonalNotesLoaded = mod.isPersonalNotesLoaded;
  return mod;
}

test('local Personal Notes fallback hides emoji/sticker pickers and context menu bound to the outgoing channel', async () => {
  mount();
  installSpies();
  setupState('chan-a');
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'local notes channel is current');
  assert.equal(mentionHides, 1, 'mention popup hidden exactly once on the fallback switch');
  assert.equal(slashHides, 1, 'slash popup hidden exactly once on the fallback switch');
  assert.equal(emojiHides, 1, 'emoji picker hidden exactly once on the fallback switch');
  assert.equal(stickerHides, 1, 'sticker picker hidden exactly once on the fallback switch');
  assert.equal(contextMenuHides, 1, 'context menu hidden exactly once on the fallback switch');
  assert.equal(threadPanelCloses, 1, 'thread panels still closed exactly once');
});

test('re-opening Personal Notes while already on it leaves pickers, menu and thread panels alone', async () => {
  mount();
  installSpies();
  setupState('personal-notes');
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'still on the notes channel');
  assert.equal(emojiHides, 0, 'emoji picker left alone on same-channel re-open');
  assert.equal(stickerHides, 0, 'sticker picker left alone on same-channel re-open');
  assert.equal(contextMenuHides, 0, 'context menu left alone on same-channel re-open');
  assert.equal(threadPanelCloses, 0, 'thread panels left alone on same-channel re-open');
});

test('a throwing picker hide does not block the local fallback open or the other dismissals', async () => {
  mount();
  installSpies();
  setupState('chan-a');
  window.EmojiPicker = { hide() { emojiHides += 1; throw new Error('boom'); } };
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'notes open completed despite the throwing hide');
  assert.equal(emojiHides, 1, 'emoji picker hide attempted exactly once');
  assert.equal(stickerHides, 1, 'sticker picker still hidden after the emoji hide threw');
  assert.equal(contextMenuHides, 1, 'context menu still hidden after the emoji hide threw');
  assert.equal(threadPanelCloses, 1, 'thread panels still closed after the emoji hide threw');
});

// The suggestion popups are dismissed before the gated picker/menu block.
// Their hides were bare (unlike the isolated picker hides added later and
// the account-switch/server-switch seams): a throwing mention hide aborted
// openPersonalNotes() after AppState.currentChannel was reassigned, so the
// slash popup, emoji/sticker pickers, context menu and thread panels all
// survived over a view that was never repainted for Personal Notes.
test('a throwing suggestion-popup hide does not block the local fallback open or the other dismissals', async () => {
  mount();
  installSpies();
  setupState('chan-a');
  window.MentionAutocomplete = { hide() { mentionHides += 1; throw new Error('boom'); } };
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(document.getElementById('content-title')?.textContent, 'Personal Notes', 'notes view repainted despite the throwing mention hide');
  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'notes open completed despite the throwing mention hide');
  assert.equal(mentionHides, 1, 'mention popup hide attempted exactly once');
  assert.equal(slashHides, 1, 'slash popup still hidden after the mention hide threw');
  assert.equal(emojiHides, 1, 'emoji picker still hidden after the mention hide threw');
  assert.equal(stickerHides, 1, 'sticker picker still hidden after the mention hide threw');
  assert.equal(contextMenuHides, 1, 'context menu still hidden after the mention hide threw');
  assert.equal(threadPanelCloses, 1, 'thread panels still closed after the mention hide threw');
});
