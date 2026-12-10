// Perf regression for the live channel-shortcuts renderer in
// features/channel-bookmarks.js.
//
// renderChannelShortcuts() appended the "Shortcuts" header and every
// shortcut row straight to the live #channel-shortcuts sidebar container
// on every load / toggle / remove re-render -- O(rows) live-DOM
// insertions (each invalidating style/layout in the persistent sidebar),
// even though createShortcutRow() had just built each row detached.
// (The channel list itself mounts via one DocumentFragment since
// 77043f41; this sidebar section was a remaining live mount.)
//
// It now builds into a detached DocumentFragment and mounts once:
// N=20 rows drop from 21 live container appends (header+rows) to a
// single fragment append and zero live appends. Operation counts are
// the primary assertions (deterministic); all checks are
// scalar/attribute only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};

const MODULE_URL = '../../src/js/features/channel-bookmarks.js';
let instance = 0;

/** Import a fresh module instance so per-module state never leaks between tests. */
async function freshModule() {
  instance += 1;
  return import(`${MODULE_URL}?test=${instance}`);
}

function makeBookmarks(n) {
  const list = [];
  for (let i = 0; i < n; i += 1) {
    list.push({
      channel_id: `ch${i}`,
      name: `chan ${i}`,
      channel_type: i % 2 ? 'voice' : 'text',
      server_id: '900',
      server_name: 'Test Server',
    });
  }
  return list;
}

// Count appends on the live container only; appends to the fragment
// and to detached rows are not container appends.
function countMounts(container) {
  const counts = { fragmentMounts: 0, liveAppends: 0 };
  const origAppend = container.appendChild.bind(container);
  let appending = false;
  container.appendChild = (node) => {
    // happy-dom re-invokes appendChild per fragment child; count only
    // the outermost call made by the renderer.
    if (appending) return origAppend(node);
    appending = true;
    try {
      if (node && node.nodeType === 11) counts.fragmentMounts += 1;
      else counts.liveAppends += 1;
      return origAppend(node);
    } finally { appending = false; }
  };
  return counts;
}

function mountContainer() {
  document.body.innerHTML = '<div id="channel-shortcuts"></div>';
  return document.getElementById('channel-shortcuts');
}

test('shortcuts mount once via a fragment with zero live appends', async () => {
  const mod = await freshModule();
  const container = mountContainer();
  const counts = countMounts(container);
  globalThis.AppState = { unreadCounts: {}, currentServer: null };
  globalThis.PlexiAPI = {
    listChannelBookmarks: async () => ({ bookmarks: makeBookmarks(20) }),
  };

  await mod.loadChannelBookmarks();

  assert.equal(counts.fragmentMounts, 1, 'built rows mount in a single fragment append');
  assert.equal(counts.liveAppends, 0, 'no per-row appends to the live container');

  const rows = [...container.querySelectorAll('.channel-shortcut-item')];
  assert.equal(rows.length, 20);
  assert.equal(container.firstElementChild.className, 'channel-category channel-shortcuts-header');
  assert.equal(container.firstElementChild.querySelector('span').textContent, 'Shortcuts');
  assert.deepEqual(
    rows.map((r) => r.dataset.channelId),
    makeBookmarks(20).map((b) => b.channel_id),
  );
  assert.equal(rows[0].getAttribute('role'), 'button');
  assert.equal(rows[0].tabIndex, 0);
  assert.equal(rows[19].querySelector('.channel-shortcut-name').textContent, 'chan 19');
});

test('re-render after load also mounts via one fragment only', async () => {
  const mod = await freshModule();
  const container = mountContainer();
  globalThis.AppState = { unreadCounts: {}, currentServer: null };
  globalThis.PlexiAPI = {
    listChannelBookmarks: async () => ({ bookmarks: makeBookmarks(5) }),
  };
  await mod.loadChannelBookmarks();

  const counts = countMounts(container);
  mod.renderChannelShortcuts();

  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.liveAppends, 0);
  assert.equal(container.querySelectorAll('.channel-shortcut-item').length, 5);
  assert.equal(container.querySelectorAll('.channel-shortcuts-header').length, 1);
});

test('empty loaded list still mounts through the fragment path', async () => {
  const mod = await freshModule();
  const container = mountContainer();
  const counts = countMounts(container);
  globalThis.AppState = { unreadCounts: {}, currentServer: null };
  globalThis.PlexiAPI = {
    listChannelBookmarks: async () => ({ bookmarks: [] }),
  };

  await mod.loadChannelBookmarks();

  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.liveAppends, 0);
  assert.equal(container.querySelectorAll('.channel-shortcut-item').length, 0);
  const empty = container.querySelector('.channel-shortcuts-empty');
  assert.equal(empty.tabIndex, -1);
  assert.match(empty.textContent, /No shortcuts yet/);
  assert.equal(container.querySelector('.channel-shortcuts-header').querySelector('span').textContent, 'Shortcuts');
});

test('not-yet-loaded render mounts the loading empty state via one fragment', async () => {
  const mod = await freshModule();
  const container = mountContainer();
  const counts = countMounts(container);
  globalThis.AppState = { unreadCounts: {}, currentServer: null };

  mod.renderChannelShortcuts();

  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.liveAppends, 0);
  assert.match(container.querySelector('.channel-shortcuts-empty').textContent, /Loading shortcuts/);
});

test('renderer source keeps the fragment mount and drops live row appends', () => {
  const src = readFileSync(new URL(
    '../../src/js/features/channel-bookmarks.js', import.meta.url), 'utf8');
  assert.equal(src.includes('const fragment = document.createDocumentFragment();'), true);
  assert.equal(src.includes('container.appendChild(fragment);'), true);
  assert.equal(src.includes('container.appendChild(createShortcutRow(bookmark, index))'), false,
    'rows are no longer appended to the live container one by one');
});
