// Perf regression for the live channel-list renderer in
// modules/servers/parts/server-list.js.
//
// renderChannelList() there appended the add-channel header, every
// category header and every row straight to the live #channel-list
// element, then re-scanned the whole subtree with
// `Array.from(list.querySelectorAll('.channel-item'))` plus a findIndex
// pass just to place the roving tab stop -- O(rows) live-DOM insertions
// and O(subtree) selector work on every render, even though
// createChannelItem() had just built each row. (The sibling renderer in
// modules/servers/channels.js already mounts via one fragment; this
// live renderer was the missed mount.)
//
// It now builds into a detached DocumentFragment (one mount) and
// collects rows/activeIndex as rows are created. Operation counts are
// the primary assertions (deterministic); all checks are
// scalar/attribute only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = {
  channels: {}, unreadCounts: {}, currentServer: null, currentUser: null,
  currentChannel: null, messages: {}, permissions: {}, servers: [], members: {},
};
window.AppState = globalThis.AppState;
window.selectChannel = () => {};
window.showToast = () => {};
window.hasPermission = () => false;
globalThis.showToast = () => {};

await import('../../src/js/ui/dom-loading.js');
const { renderChannelList } = await import('../../src/js/modules/servers/parts/server-list.js');
const { bumpChannelStateVersion } = await import('../../src/js/modules/servers/channels-list-memo.js');

function makeChannels(n) {
  const list = [
    { id: 'cat1', channel_type: 'category', name: 'Cat One' },
    { id: 'cat2', channel_type: 'category', name: 'Cat Two' },
  ];
  for (let i = 0; i < n; i += 1) {
    list.push({ id: `ch${i}`, channel_type: 'text', name: `chan ${i}`, category_id: i % 2 ? 'cat1' : 'cat2' });
  }
  list.push({ id: 'uncat', channel_type: 'text', name: 'uncat', category_id: null });
  return list;
}

// Render with counters on the live list element only; the fragment and
// the rows it carries are detached, so their appends are not counted.
function renderCounted(channels, activeId) {
  bumpChannelStateVersion();
  globalThis.AppState.channels = { s1: channels };
  globalThis.AppState.currentChannel = activeId ? { id: activeId } : null;
  globalThis.AppState.currentServer = null;
  document.body.innerHTML = '<div id="channel-list"></div>';
  const list = document.getElementById('channel-list');
  const counts = { fragmentMounts: 0, liveAppends: 0, channelItemQueries: 0 };
  const origAppend = list.appendChild.bind(list);
  let appending = false;
  list.appendChild = (node) => {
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
  const origQsa = list.querySelectorAll.bind(list);
  list.querySelectorAll = (sel) => {
    if (sel === '.channel-item') counts.channelItemQueries += 1;
    return origQsa(sel);
  };
  renderChannelList('s1');
  list.appendChild = origAppend;
  list.querySelectorAll = origQsa;
  return { list, counts };
}

const rowIds = (list) => [...list.querySelectorAll('.channel-item')].map((el) => el.dataset.channelId);

test('live channel list mounts once via a fragment and never re-scans for rows', () => {
  const { list, counts } = renderCounted(makeChannels(20), 'ch7');
  assert.equal(counts.fragmentMounts, 1, 'built rows mount in a single fragment append');
  assert.equal(counts.liveAppends, 0, 'no per-row appends to the live list');
  assert.equal(counts.channelItemQueries, 0,
    'no querySelectorAll(.channel-item) subtree scan during render');
  assert.equal(list.getAttribute('aria-busy'), 'false');

  const rows = [...list.querySelectorAll('.channel-item')];
  assert.equal(rows.length, 21);
  // Render order unchanged: add-channel header, uncategorized first,
  // then cat1 children (odd ids), then cat2 children (even ids).
  assert.deepEqual(rowIds(list), [
    'uncat',
    'ch1', 'ch3', 'ch5', 'ch7', 'ch9', 'ch11', 'ch13', 'ch15', 'ch17', 'ch19',
    'ch0', 'ch2', 'ch4', 'ch6', 'ch8', 'ch10', 'ch12', 'ch14', 'ch16', 'ch18',
  ]);
  const tabStops = rows.filter((r) => r.tabIndex === 0);
  assert.equal(tabStops.length, 1);
  assert.equal(tabStops[0].dataset.channelId, 'ch7');
  assert.equal(rows.findIndex((r) => r.getAttribute('aria-current') === 'page'), 4);
});

test('with no active channel the first collected row owns the tab stop', () => {
  const { list, counts } = renderCounted(makeChannels(6), null);
  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.liveAppends, 0);
  assert.equal(counts.channelItemQueries, 0);
  const rows = [...list.querySelectorAll('.channel-item')];
  assert.equal(rows.length, 7);
  assert.equal(rows.filter((r) => r.tabIndex === 0).length, 1);
  assert.equal(rows[0].tabIndex, 0);
  assert.equal(rows[0].dataset.channelId, 'uncat');
});

test('numeric/string id mismatch still lands the tab stop on the active row', () => {
  // Old findIndex compared String() on both sides; keep that behaviour
  // even though createChannelItem marks aria-current with strict ===.
  const channels = [
    { id: 3, channel_type: 'text', name: 'numeric', category_id: null },
    { id: 'x', channel_type: 'text', name: 'other', category_id: null },
  ];
  const { list, counts } = renderCounted(channels, '3');
  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.channelItemQueries, 0);
  const rows = [...list.querySelectorAll('.channel-item')];
  const tabStops = rows.filter((r) => r.tabIndex === 0);
  assert.equal(tabStops.length, 1);
  assert.equal(tabStops[0].dataset.channelId, '3');
});

test('empty list still mounts through the fragment path with no rows', () => {
  const { list, counts } = renderCounted([], null);
  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.liveAppends, 0);
  assert.equal(counts.channelItemQueries, 0);
  assert.equal(list.querySelectorAll('.channel-item').length, 0);
});

test('renderer source keeps the fragment mount and drops the subtree re-scan', () => {
  const src = readFileSync(new URL(
    '../../src/js/modules/servers/parts/server-list.js', import.meta.url), 'utf8');
  assert.equal(src.includes('const fragment = document.createDocumentFragment();'), true);
  assert.equal(src.includes('list.appendChild(fragment);'), true);
  assert.equal(src.includes("Array.from(list.querySelectorAll('.channel-item'))"), false,
    'render path no longer spreads a fresh subtree query into rows');
});
