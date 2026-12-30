// PlexiSum keeps local drafts, offline workbook bytes and per-workbook WALs in
// browser-wide IndexedDB databases (no account in the name). They hold private
// workbook content, so they must not survive a logout or an account switch:
// the next account can otherwise list and reopen the previous account's drafts.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');
const { clearCacheImpl } = await import('../../src/js/state/clear.js');
const { getDraft, saveDraft } = await import(
  '../../src/js/suite/apps/plexisum/local-drafts.js'
);
const { getCachedWorkbook, putCachedWorkbook } = await import(
  '../../src/js/suite/apps/plexisum/local-cache.js'
);
const { ClientWAL } = await import('../../src/js/suite/shared/client-wal.js');

function bytes(...values) {
  return new Uint8Array(values);
}

async function seedLocalSumData({ draftId, workbookId }) {
  await saveDraft({
    id: draftId,
    title: 'Private workbook draft',
    linked: false,
    bytes: bytes(1, 2, 3),
  });
  await putCachedWorkbook(workbookId, 1, 'Private workbook', bytes(4, 5));
  const wal = new ClientWAL(workbookId);
  await wal.open();
  try {
    await wal.appendOp({
      operation_id: `op-${workbookId}`,
      operation_type: 'set_cell',
      base_revision: 0,
      sheet_id: 's1',
      cells: [],
    });
  } finally {
    await wal.close();
  }
}

async function assertLocalSumDataGone({ draftId, workbookId }) {
  assert.equal(await getDraft(draftId), null, 'local draft must be gone');
  assert.equal(await getCachedWorkbook(workbookId), null, 'offline workbook must be gone');
  const wal = new ClientWAL(workbookId);
  await wal.open();
  try {
    assert.deepEqual(await wal.getPendingOps(), [], 'WAL operations must be gone');
  } finally {
    await wal.close();
  }
}

// Runs first: lastReconciledUserId is still null, so this is the after-reload
// path, where the persisted marker is the only record of the previous account.
test('a new account detected from the persisted marker clears the previous account data', async () => {
  localStorage.clear();
  localStorage.setItem('plexichat-active-user-id', 'reload-a');
  await seedLocalSumData({ draftId: 'reload-draft', workbookId: 'reload-wb' });

  await reconcileUserScopedCache('reload-b');

  assert.equal(localStorage.getItem('plexichat-active-user-id'), 'reload-b');
  await assertLocalSumDataGone({ draftId: 'reload-draft', workbookId: 'reload-wb' });
});

test('logout clears PlexiSum local drafts, offline workbooks and WALs', async () => {
  await seedLocalSumData({ draftId: 'logout-draft', workbookId: 'logout-wb' });

  await clearCacheImpl({ db: null, currentUser: { id: 'logout-user' } }, 'PlexichatCache');

  await assertLocalSumDataGone({ draftId: 'logout-draft', workbookId: 'logout-wb' });
});

test('logout then login as another user leaves no stale local data', async () => {
  localStorage.clear();
  await reconcileUserScopedCache('probe-a');
  await seedLocalSumData({ draftId: 'probe-draft', workbookId: 'probe-wb' });
  localStorage.setItem('plexichat-last-channel-id', 'channel-from-a');
  localStorage.setItem('plexichat_api_cache', '{"version":"1.1","timestamp":1,"data":{}}');

  // Logout (settings/logout.js -> clearCache) then the next account's boot.
  await clearCacheImpl({ db: null, currentUser: { id: 'probe-a' } }, 'PlexichatCache');
  await reconcileUserScopedCache('probe-b');

  await assertLocalSumDataGone({ draftId: 'probe-draft', workbookId: 'probe-wb' });
  assert.equal(localStorage.getItem('plexichat-last-channel-id'), null);
  assert.equal(localStorage.getItem('plexichat_api_cache'), null);
});

test('a repeated boot for the same account keeps its local PlexiSum data', async () => {
  await reconcileUserScopedCache('steady-user');
  await saveDraft({
    id: 'steady-draft',
    title: 'Still mine',
    linked: false,
    bytes: bytes(7),
  });

  await reconcileUserScopedCache('steady-user');

  assert.ok(await getDraft('steady-draft'), 'same account must keep its draft');
});
