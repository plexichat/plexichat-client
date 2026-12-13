// Perf regression for the channel-list renderer.
//
// renderChannelList() used to append every row (and category header) straight
// to the live #channel-list element, then re-scan the whole subtree with
// `[...list.querySelectorAll('.channel-item')]` plus a findIndex pass just to
// place the roving tab stop -- O(rows) live-DOM insertions and O(subtree)
// selector work on every render, even though createChannelItem() had just
// built each row and already knew which one was active.
//
// The renderer now builds into a detached DocumentFragment (one mount) and
// collects rows/activeIndex as it creates them. Operation counts are the
// primary assertions (deterministic); all checks are scalar/attribute only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = {
  channels: {}, unreadCounts: {}, currentServer: null, currentUser: null,
  currentChannel: null, messages: {},
};

const { renderChannelList } = await import('../../src/js/modules/servers/channels.js');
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

// Render with counters on the live list element only; the fragment and the
// rows it carries are detached, so their appends are not counted here.
function renderCounted(channels, activeId) {
  bumpChannelStateVersion();
  globalThis.AppState.channels = { s1: channels };
  globalThis.AppState.currentChannel = activeId ? { id: activeId } : null;
  globalThis.AppState.currentServer = null;
  document.body.innerHTML = '<div id="channel-list"></div>';
  const list = document.getElementById('channel-list');
  const counts = { fragmentMounts: 0, channelItemQueries: 0 };
  const origAppend = list.appendChild.bind(list);
  list.appendChild = (node) => {
    if (node && node.nodeType === 11) counts.fragmentMounts += 1;
    return origAppend(node);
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

test('channel list mounts once via a fragment and never re-scans for rows', () => {
  const { list, counts } = renderCounted(makeChannels(20), 'ch7');
  assert.equal(counts.fragmentMounts, 1, 'built rows mount in a single fragment append');
  assert.equal(counts.channelItemQueries, 0,
    'no querySelectorAll(.channel-item) subtree scan during render');

  const rows = [...list.querySelectorAll('.channel-item')];
  assert.equal(rows.length, 21);
  // Render order is unchanged: uncategorized first, then cat1 children
  // (odd ids), then cat2 children (even ids).
  assert.deepEqual(rowIds(list), [
    'uncat',
    'ch1', 'ch3', 'ch5', 'ch7', 'ch9', 'ch11', 'ch13', 'ch15', 'ch17', 'ch19',
    'ch0', 'ch2', 'ch4', 'ch6', 'ch8', 'ch10', 'ch12', 'ch14', 'ch16', 'ch18',
  ]);
  // The collected active index still lands the sole tab stop on the active row.
  const tabStops = rows.filter((r) => r.tabIndex === 0);
  assert.equal(tabStops.length, 1);
  assert.equal(tabStops[0].dataset.channelId, 'ch7');
  assert.equal(rows.findIndex((r) => r.getAttribute('aria-current') === 'page'), 4);
  assert.equal(rows[4].dataset.channelId, 'ch7');
});

test('with no active channel the first collected row owns the tab stop', () => {
  const { list, counts } = renderCounted(makeChannels(6), null);
  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.channelItemQueries, 0);
  const rows = [...list.querySelectorAll('.channel-item')];
  assert.equal(rows.length, 7);
  assert.equal(rows.filter((r) => r.tabIndex === 0).length, 1);
  assert.equal(rows[0].tabIndex, 0);
  assert.equal(rows[0].dataset.channelId, 'uncat');
});

test('empty list still shows the empty state through the fragment path', () => {
  const { list, counts } = renderCounted([], null);
  assert.equal(counts.fragmentMounts, 1);
  assert.equal(counts.channelItemQueries, 0);
  assert.equal(list.querySelectorAll('.channel-item').length, 0);
  assert.ok((list.textContent || '').includes('No channels'));
});

test('renderer source keeps the fragment mount and drops the subtree re-scan', () => {
  const src = readFileSync(new URL(
    '../../src/js/modules/servers/channels.js', import.meta.url), 'utf8');
  assert.equal(src.includes('const fragment = document.createDocumentFragment();'), true);
  assert.equal(src.includes('list.appendChild(fragment);'), true);
  assert.equal(src.includes("[...list.querySelectorAll('.channel-item')]"), false,
    'render path no longer spreads a fresh subtree query into rows');
});
