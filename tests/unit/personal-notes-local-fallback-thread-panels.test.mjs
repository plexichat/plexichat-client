/**
 * Regression: the per-channel thread drawer/pane survived switching to
 * Personal Notes via its local-storage fallback.
 *
 * openPersonalNotes() has two paths. The cloud path goes through
 * selectChannel(), which closes the thread panels on a real channel
 * change. The local fallback assigns AppState.currentChannel directly
 * (bypassing selectChannel) and dismisses the mention/slash suggestion
 * popups, but left the thread drawer/pane open: both are appended
 * outside the repainted messages container, still bound to the outgoing
 * channel's thread, floating over the Personal Notes view. This mirrors
 * the selectChannel / _selectServer / channel-delete bypasses fixed for
 * window.closeThreadPanels elsewhere.
 *
 * Functional: drives the real openPersonalNotes() with the notes
 * endpoint refusing, spying on window.closeThreadPanels. Scalar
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

let threadPanelCloses = 0;
let mentionHides = 0;
let slashHides = 0;
function installSpies() {
  threadPanelCloses = 0;
  mentionHides = 0;
  slashHides = 0;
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
  const mod = await import(`../../src/js/friends/notes/index.js?v=thread-panels-${importTag}`);
  for (const name of ['isPersonalNotesLoaded', 'setPersonalNotesLoaded', 'getPersonalNotes', 'savePersonalNotes']) {
    globalThis[name] = mod[name];
  }
  window.isPersonalNotesLoaded = mod.isPersonalNotesLoaded;
  return mod;
}

test('local Personal Notes fallback closes thread panels bound to the outgoing channel', async () => {
  mount();
  installSpies();
  setupState('chan-a');
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'local notes channel is current');
  assert.equal(AppState.currentServer, null, 'server cleared by the notes open');
  assert.equal(threadPanelCloses, 1, 'thread panels closed exactly once on the fallback switch');
  assert.equal(mentionHides, 1, 'mention popup still dismissed');
  assert.equal(slashHides, 1, 'slash popup still dismissed');
});

test('re-opening Personal Notes while already on it leaves thread panels alone', async () => {
  mount();
  installSpies();
  setupState('personal-notes');
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'still on the notes channel');
  assert.equal(threadPanelCloses, 0, 'thread panels left alone on same-channel re-open');
});

test('a throwing closeThreadPanels does not block the local fallback open', async () => {
  mount();
  installSpies();
  setupState('chan-a');
  window.closeThreadPanels = () => { threadPanelCloses += 1; throw new Error('boom'); };
  const { openPersonalNotes } = await freshModule();

  await openPersonalNotes();

  assert.equal(AppState.currentChannel?.id, 'personal-notes', 'notes open completed despite the throwing close');
  assert.equal(threadPanelCloses, 1, 'thread-panel close attempted exactly once');
});
