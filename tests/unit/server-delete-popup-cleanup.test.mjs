/**
 * Regression: body-level popups and thread panels survived server
 * deletion / leaving.
 *
 * deleteChannel (local) and handleChannelDelete (gateway) dismiss the
 * emoji/sticker pickers, context menu, suggestion popups and thread
 * panels because they bypass selectChannel. The server-deletion seams
 * bypass it too, but worse: deleteServer / leaveServer (both twins) and
 * handleServerDelete pre-null AppState.currentServer/currentChannel and
 * only then call selectServer('home'), so _selectServer reads
 * previousServerId == nextServerId == null, its server-switch dismissal
 * guard is false, and the Home landing (which may auto-open no DM, hence
 * never calls selectChannel) repaints Welcome with the deleted server's
 * popups/thread drawer still floating over it. Each deletion seam must
 * therefore dismiss all five popups and close the thread panels itself,
 * every hide isolated so a throwing popup cannot abort the navigation.
 *
 * Functional: drives the real deletions with hide() spies on window.
 * Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });

const SERVER = '2000000000000000001';
const OTHER = '2000000000000000002';

globalThis.AppState = {
  currentUser: { id: '1000000000000000001' },
  currentServer: null,
  currentChannel: null,
  servers: [],
  channels: {}, members: {}, roles: {}, permissions: {},
  relationships: [], lastRead: {}, unreadCounts: {},
};
globalThis.PlexiAPI = {
  deleteServer: async () => ({}),
  leaveServer: async () => ({}),
};
globalThis.prompt = () => 'Doomed';
globalThis.confirm = () => true;
win.showToast = () => {};
win.renderServerList = () => {};

const membership = await import('../../src/js/modules/servers/parts/server-membership.js');
const { handleServerDelete } = await import('../../src/js/modules/servers/parts/server-roles.js');
const actions = await import('../../src/js/modules/servers/server-actions.js');

const POPUPS = ['MentionAutocomplete', 'SlashCommands', 'EmojiPicker', 'StickerPicker', 'ContextMenu'];

let events = [];
let selections = [];
function installSpies(throwOn = null) {
  events = [];
  selections = [];
  for (const name of POPUPS) {
    win[name] = {
      hide() {
        events.push(name);
        if (name === throwOn) throw new Error('boom');
      },
    };
  }
  win.closeThreadPanels = () => {
    events.push('closeThreadPanels');
    if (throwOn === 'closeThreadPanels') throw new Error('boom');
  };
  win.loadServers = async () => { events.push('loadServers'); };
  win.selectServer = (target) => { selections.push(String(target)); events.push(`selectServer:${target}`); };
}

function resetState() {
  AppState.servers = [
    { id: SERVER, name: 'Doomed' },
    { id: OTHER, name: 'Other' },
  ];
  AppState.currentServer = { id: SERVER, name: 'Doomed' };
  AppState.currentChannel = { id: 'chan-1' };
}

const ALL_DISMISSED = [...POPUPS, 'closeThreadPanels'].join(',');

test('membership deleteServer dismisses every popup and thread panels before navigating home', async () => {
  resetState();
  installSpies();
  await membership.deleteServer(SERVER);
  assert.equal(events.slice(0, 6).join(','), ALL_DISMISSED, 'all dismissals fire first');
  assert.equal(events[6], 'loadServers', 'dismissals precede the awaited reload');
  assert.equal(selections.join(','), 'home', 'navigates home');
  assert.equal(AppState.currentServer, null);
  assert.equal(AppState.currentChannel, null);
});

test('membership leaveServer dismisses every popup even when one hide throws', async () => {
  resetState();
  installSpies('EmojiPicker');
  await membership.leaveServer(SERVER);
  assert.equal(events.slice(0, 6).join(','), ALL_DISMISSED, 'a throwing hide does not abort the other dismissals');
  assert.equal(selections.join(','), 'home', 'navigation still happens');
  assert.equal(AppState.currentServer, null);
});

test('handleServerDelete dismisses popups only when the deleted server is current', () => {
  resetState();
  installSpies();
  handleServerDelete({ id: OTHER });
  assert.equal(events.join(','), '', 'deleting a background server leaves the open view untouched');
  assert.equal(selections.length, 0, 'no home navigation for a background server');

  resetState();
  installSpies('closeThreadPanels');
  handleServerDelete({ id: SERVER });
  assert.equal(events.slice(0, 6).join(','), ALL_DISMISSED, 'current-server deletion dismisses everything');
  assert.equal(selections.join(','), 'home', 'navigates home despite a throwing thread close');
  assert.equal(AppState.currentChannel, null);
});

test('server-actions twin deleteServer/leaveServer dismiss every popup', async () => {
  resetState();
  installSpies();
  await actions.deleteServer(SERVER);
  assert.equal(events.slice(0, 6).join(','), ALL_DISMISSED, 'twin deleteServer dismisses before reload');
  assert.equal(selections.join(','), 'home');

  resetState();
  installSpies('StickerPicker');
  await actions.leaveServer(SERVER);
  assert.equal(events.slice(0, 6).join(','), ALL_DISMISSED, 'twin leaveServer survives a throwing hide');
  assert.equal(selections.join(','), 'home');
});
