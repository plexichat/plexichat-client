// PlexiSum's draft auto-save is debounced and asynchronous: it exports the
// workbook bytes and then puts them into IndexedDB. Two saves can overlap - a
// debounced edit save and a pagehide/dispose flush, or a viewer that was
// reopened for the same draft id - and with no owner the slower, older export
// lands last and overwrites the newer draft with stale bytes. These tests drive
// the real installPersistence() with deferred exports and assert the stored
// draft, so the generation/chained-write guard is pinned behaviorally.

import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

// installPersistence() binds a pagehide listener when a window exists; the
// auto-save path under test does not use window timers.
globalThis.window = { addEventListener() {} };

const { installPersistence } = await import(
  '../../src/js/suite/apps/plexisum/local-viewer/persistence.js'
);
const { getDraft, clearDrafts } = await import(
  '../../src/js/suite/apps/plexisum/local-drafts.js'
);

function deferred() {
  let resolve;
  const promise = new Promise((settle) => { resolve = settle; });
  return { promise, resolve };
}

/** Mount the persistence phase the way the local viewer does. */
function mountViewer(draftId, exportBytes) {
  const api = {};
  const live = { saveTimer: null };
  installPersistence({
    handle: { workbook: { title: 'Workbook' }, exportBytes },
    filename: 'workbook.plexisum',
    state: { dirty: true },
    linkedToServer: false,
    draftId,
    draftBaseline: null,
    banner: {},
    api,
    live,
  });
  return api;
}

beforeEach(async () => {
  await clearDrafts();
});

test('a save from the current viewer still persists the draft', async () => {
  const api = mountViewer('draft-single', async () => new Uint8Array([7]));

  await api.autoSave();

  const draft = await getDraft('draft-single');
  assert.deepEqual(draft.bytes, new Uint8Array([7]));
});

test('overlapping saves cannot land out of order', async () => {
  const first = deferred();
  const second = deferred();
  const exports = [first, second];
  const api = mountViewer('draft-overlap', () => exports.shift().promise);

  const slow = api.autoSave();
  const fast = api.autoSave();

  // The later save finishes first; the earlier, slower export resolves last.
  second.resolve(new Uint8Array([2]));
  await fast;
  first.resolve(new Uint8Array([1]));
  await slow;

  const draft = await getDraft('draft-overlap');
  assert.deepEqual(draft.bytes, new Uint8Array([2]), 'the newer export wins');
});

test('a reopened viewer owns the draft over the viewer it replaced', async () => {
  const oldExport = deferred();
  const oldApi = mountViewer('draft-reopen', () => oldExport.promise);
  const oldSave = oldApi.autoSave();

  // The launcher replaces the viewer DOM and mounts a fresh one for the same
  // linked draft id while the old export is still running.
  const newApi = mountViewer('draft-reopen', async () => new Uint8Array([2]));
  await newApi.autoSave();

  oldExport.resolve(new Uint8Array([1]));
  await oldSave;

  const draft = await getDraft('draft-reopen');
  assert.deepEqual(draft.bytes, new Uint8Array([2]), 'the reopened viewer wins');
});

test('a save the replaced viewer starts after the reopen cannot write', async () => {
  const oldExport = deferred();
  const oldApi = mountViewer('draft-late', () => oldExport.promise);
  const newApi = mountViewer('draft-late', async () => new Uint8Array([2]));
  await newApi.autoSave();

  // The old viewer's debounced timer fires only after the new viewer mounted.
  const late = oldApi.autoSave();
  oldExport.resolve(new Uint8Array([1]));
  await late;

  const draft = await getDraft('draft-late');
  assert.deepEqual(draft.bytes, new Uint8Array([2]), 'the stale viewer is fenced out');
});
