// Perf regression for the channel topic-history renderer in
// features/channel-topic-history.js.
//
// render() appended every entry row straight to the live
// #channel-topic-history-list element -- O(rows) live-DOM insertions
// (each invalidating style/layout in the open dialog) -- even though
// renderEntry() had just built each row detached. The channel list and
// the channel shortcuts already mount via one DocumentFragment
// (77043f41, 7e3513d2); this dialog list was a remaining live mount.
//
// It now builds into a detached DocumentFragment and mounts once.
// N=20 rows drop from 20 live list appends to zero live appends and a
// single fragment mount for the entries (plus one fragment mount for
// the loading state shown while refreshing). Operation counts are the
// primary assertions (deterministic); all checks are scalar/attribute
// only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
window.showToast = () => {};

const MODULE_URL = '../../src/js/features/channel-topic-history.js';
let instance = 0;

/** Import a fresh module instance so per-module state never leaks between tests. */
async function freshModule() {
  instance += 1;
  return import(`${MODULE_URL}?test=${instance}`);
}

function resetDom() {
  document.body.innerHTML = '';
  delete globalThis.PlexiAPI;
}

function stubApi(entries) {
  globalThis.PlexiAPI = {
    getChannelTopicHistory: async () => entries,
  };
}

function makeEntries(n) {
  const list = [];
  const now = Date.now();
  for (let i = 0; i < n; i += 1) {
    list.push({
      id: String(100 - i),
      channel_id: '9',
      topic: `topic ${i}`,
      changed_by: String(i),
      user: { username: `user${i}` },
      changed_at: now - i * 60_000,
    });
  }
  return list;
}

// Count appends on the live list only; appends to the fragment and to
// detached rows are not list appends.
function countMounts(list) {
  const counts = { fragmentMounts: 0, liveAppends: 0 };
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
  return counts;
}

test('topic-history entries mount via a fragment with zero live appends', async () => {
  resetDom();
  const mod = await freshModule();
  stubApi(makeEntries(20));

  // First open creates the modal/list so the live list can be instrumented.
  await mod.openChannelTopicHistory({ id: '9', name: 'general' });
  const list = document.getElementById('channel-topic-history-list');
  const counts = countMounts(list);

  // Re-opening refreshes: one fragment for the loading state and one
  // for the rebuilt entry rows, and no per-row live appends.
  await mod.openChannelTopicHistory({ id: '9', name: 'general' });

  assert.equal(counts.liveAppends, 0, 'no per-row appends to the live list');
  assert.equal(counts.fragmentMounts, 2, 'loading + entries each mount once via a fragment');

  const rows = [...list.querySelectorAll('.feature-list-item')];
  assert.equal(rows.length, 20);
  assert.deepEqual(
    rows.map((r) => r.dataset.entryId),
    makeEntries(20).map((e) => e.id),
  );
  assert.equal(rows[0].querySelector('.feature-item-title').textContent, 'topic 0');
  assert.equal(rows[19].querySelector('.feature-item-title').textContent, 'topic 19');
  assert.equal(list.getAttribute('aria-busy'), 'false');
});

test('empty history still mounts through the fragment path', async () => {
  resetDom();
  const mod = await freshModule();
  stubApi(makeEntries(3));
  await mod.openChannelTopicHistory({ id: '9', name: 'general' });

  const list = document.getElementById('channel-topic-history-list');
  const counts = countMounts(list);
  stubApi([]);
  await mod.openChannelTopicHistory({ id: '9', name: 'general' });

  assert.equal(counts.liveAppends, 0);
  assert.equal(counts.fragmentMounts, 2, 'loading + empty state each mount via a fragment');
  assert.equal(list.querySelectorAll('.feature-list-item').length, 0);
  assert.match(list.querySelector('.feature-empty').textContent, /No topic changes recorded yet/);
});

test('renderer source keeps the fragment mount and drops live row appends', () => {
  const src = readFileSync(new URL(
    '../../src/js/features/channel-topic-history.js', import.meta.url), 'utf8');
  assert.equal(src.includes('const fragment = document.createDocumentFragment();'), true);
  assert.equal(src.includes('fragment.appendChild(renderEntry(entry))'), true);
  assert.equal(src.includes('list.appendChild(renderEntry(entry))'), false,
    'rows are no longer appended to the live list one by one');
});
