import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import {
  clearCachedWorkbooks,
  getCachedWorkbook,
  listCachedWorkbooks,
  putCachedWorkbook,
} from '../../src/js/suite/apps/plexisum/local-cache.js';
import {
  clearDrafts,
  getDraft,
  saveDraft,
} from '../../src/js/suite/apps/plexisum/local-drafts.js';
import { ClientWAL } from '../../src/js/suite/shared/client-wal.js';

// IndexedDB stores structured clones, so a *string* snowflake survives byte
// for byte — but only if the cache keys and records preserve strings and never
// coerce through Number. These tests pin that contract: a value past
// Number.MAX_SAFE_INTEGER must round-trip exactly through every offline cache,
// and a rounded numeric input must NOT be silently matched to the exact
// string (which would address the wrong workbook).
const BIG = '9007199254740993'; // 2**53 + 1, not representable as a JS Number
const ROUNDED = String(Number(BIG)); // '9007199254740992'

function bytes(...values) {
  return new Uint8Array(values);
}

beforeEach(async () => {
  await clearCachedWorkbooks();
  await clearDrafts();
});

test('local workbook cache round-trips an exact snowflake string id', async () => {
  assert.equal(await putCachedWorkbook(BIG, 1, 'Big', bytes(1, 2)), true);

  const cached = await getCachedWorkbook(BIG);
  assert.ok(cached, 'workbook is cached under the exact string id');
  assert.equal(cached.id, BIG);
  assert.equal(typeof cached.id, 'string');

  const listed = await listCachedWorkbooks();
  assert.deepEqual(
    listed.map((row) => row.id),
    [BIG],
  );
});

test('local workbook cache keys a rounded number separately from the true id', async () => {
  // A caller that already rounded the id stores under the rounded key; the
  // exact string must not resolve to that record.
  await putCachedWorkbook(Number(BIG), 1, 'Rounded', bytes(3));
  assert.ok(await getCachedWorkbook(ROUNDED), 'the rounded key resolves');
  assert.equal(await getCachedWorkbook(BIG), null, 'the exact id must not alias it');
  assert.equal((await listCachedWorkbooks())[0].id, ROUNDED);
});

test('local drafts round-trip an exact snowflake string id', async () => {
  await saveDraft({ id: BIG, title: 'Draft', linked: true, bytes: bytes(1) });

  const draft = await getDraft(BIG);
  assert.ok(draft, 'draft is cached under the exact string id');
  assert.equal(draft.id, BIG);
  assert.equal(typeof draft.id, 'string');
});

test('client WAL keeps the workbook and sheet ids as exact strings', async () => {
  const wal = new ClientWAL(BIG);
  await wal.open();
  try {
    await wal.appendOp({
      operation_id: 'op-1',
      operation_type: 'set_cell',
      base_revision: 0,
      sheet_id: BIG,
      cells: [],
    });
    const pending = await wal.getPendingOps();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].sheet_id, BIG);
  } finally {
    await wal.close();
  }
});
