import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb } from './test-db.mjs';

import { encodeContainer, COMPRESS_NONE } from '../../src/js/suite/apps/plexisum/container.js';
import { openLocalWorkbook } from '../../src/js/suite/apps/plexisum/local-file.js';
import {
    DRAFT_LIMITS,
    saveDraft,
    getDraft,
    listDrafts,
    removeDraft,
    clearDrafts,
} from '../../src/js/suite/apps/plexisum/local-drafts.js';

const SCHEMA = `
CREATE TABLE sum_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sum_sheets (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE sum_cells (
    sheet_id TEXT NOT NULL, row_index INTEGER NOT NULL, column_index INTEGER NOT NULL,
    value_type TEXT NOT NULL, value_json TEXT, formula TEXT, style_json TEXT,
    revision INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (sheet_id, row_index, column_index)
);
CREATE TABLE sum_operations (
    operation_id TEXT PRIMARY KEY, actor_id INTEGER NOT NULL, base_revision INTEGER NOT NULL,
    result_revision INTEGER NOT NULL, operation_type TEXT NOT NULL, payload_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE sum_freeze (sheet_id TEXT PRIMARY KEY, freeze_rows INTEGER NOT NULL DEFAULT 0, freeze_columns INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sum_validations (
    id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL, row_start INTEGER NOT NULL, row_end INTEGER NOT NULL,
    column_start INTEGER NOT NULL, column_end INTEGER NOT NULL, rule_type TEXT NOT NULL,
    criteria_json TEXT NOT NULL, allow_blank INTEGER NOT NULL DEFAULT 1, message TEXT,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE sum_conditional_formats (
    id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL, row_start INTEGER NOT NULL, row_end INTEGER NOT NULL,
    column_start INTEGER NOT NULL, column_end INTEGER NOT NULL, rule_type TEXT NOT NULL,
    criteria_json TEXT NOT NULL, style_json TEXT NOT NULL, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL
);
`;

function openNodeSqlite(dbBytes) {
    const db = new DatabaseSync(':memory:');
    db.deserialize(dbBytes);
    return {
        raw: db,
        all: (sql, ...params) => db.prepare(sql).all(...params),
        get: (sql, ...params) => db.prepare(sql).get(...params),
        run: (sql, ...params) => {
            const info = db.prepare(sql).run(...params);
            return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
        },
        exec: (sql) => db.exec(sql),
        serialize: () => serializeDb(db),
        close: () => db.close(),
    };
}

function makeSeedContainer() {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Main', 0, 0, 1, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '5', NULL, NULL, 1, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 1, 'text', '\"keep\"', NULL, NULL, 1, 1)");
    const bytes = serializeDb(db);
    db.close();
    return encodeContainer(bytes, { compression: COMPRESS_NONE });
}

beforeEach(async () => {
    await clearDrafts();
});

test('draft store round-trips save → get → list → remove', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const baseline = new Uint8Array([9, 9]);
    await saveDraft({ id: '42', title: 'My sheet', linked: true, bytes, baseline });

    const draft = await getDraft('42');
    assert.equal(draft.title, 'My sheet');
    assert.equal(draft.linked, true);
    assert.deepEqual(draft.bytes, bytes);
    assert.deepEqual(draft.baseline, baseline);

    const list = await listDrafts();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, '42');
    assert.equal(list[0].linked, true);

    await removeDraft('42');
    assert.equal(await getDraft('42'), null);
    assert.deepEqual(await listDrafts(), []);
});

test('unlinked drafts carry no baseline and are listed as local-only', async () => {
    await saveDraft({ id: 'draft-abc', title: 'Local notes', linked: false, bytes: new Uint8Array([7]) });
    const draft = await getDraft('draft-abc');
    assert.equal(draft.linked, false);
    assert.equal(draft.baseline, null);

    const list = await listDrafts();
    assert.equal(list[0].linked, false);
});

test('saveDraft overwrites an existing draft with the same id', async () => {
    await saveDraft({ id: '42', title: 'Old', linked: true, bytes: new Uint8Array([1]) });
    await saveDraft({ id: '42', title: 'New', linked: true, bytes: new Uint8Array([2]), baseline: new Uint8Array([3]) });
    const draft = await getDraft('42');
    assert.equal(draft.title, 'New');
    assert.deepEqual(draft.bytes, new Uint8Array([2]));
    assert.deepEqual(draft.baseline, new Uint8Array([3]));
    assert.equal((await listDrafts()).length, 1);
});

test('draft store evicts the oldest drafts beyond the count budget', async () => {
    const original = DRAFT_LIMITS.count;
    DRAFT_LIMITS.count = 3;
    try {
        await saveDraft({ id: 'd1', title: 'One', linked: false, bytes: new Uint8Array([1]) });
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        await saveDraft({ id: 'd2', title: 'Two', linked: false, bytes: new Uint8Array([2]) });
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        await saveDraft({ id: 'd3', title: 'Three', linked: false, bytes: new Uint8Array([3]) });
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        // Exceeding the budget evicts the oldest (d1), never the new write.
        await saveDraft({ id: 'd4', title: 'Four', linked: false, bytes: new Uint8Array([4]) });

        const list = await listDrafts();
        assert.deepEqual(list.map((draft) => draft.id).sort(), ['d2', 'd3', 'd4']);
        assert.equal(await getDraft('d1'), null);
        assert.ok(await getDraft('d4'), 'the just-saved draft survives');
    } finally {
        DRAFT_LIMITS.count = original;
    }
});

test('draft store evicts oldest drafts beyond the total-bytes budget', async () => {
    const original = DRAFT_LIMITS.totalBytes;
    DRAFT_LIMITS.totalBytes = 6;
    try {
        await saveDraft({ id: 'big-old', title: 'Old', linked: false, bytes: new Uint8Array([1, 1, 1, 1]) });
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        await saveDraft({ id: 'new', title: 'New', linked: false, bytes: new Uint8Array([2, 2, 2, 2]) });

        // Total (8) exceeds the 6-byte budget; the oldest draft is evicted.
        assert.equal(await getDraft('big-old'), null);
        assert.ok(await getDraft('new'));
    } finally {
        DRAFT_LIMITS.totalBytes = original;
    }
});

test('edits survive a reload: draft bytes reopen with the diff baseline intact', async () => {
    const original = await makeSeedContainer();

    // First session: open the original, edit A1, and auto-save the edited
    // bytes together with the original baseline (what the viewer persists).
    const session = await openLocalWorkbook(original, { openDb: openNodeSqlite, title: 'Survive' });
    session.setCell('s1', { row: 0, column: 0, value: 99 });
    const editedBytes = await session.exportBytes();
    await saveDraft({
        id: '42',
        title: 'Survive',
        linked: true,
        bytes: editedBytes,
        baseline: original,
    });
    session.close();

    // Second session (page reload): restore the draft bytes against the
    // original baseline, exactly as openCachedWorkbookOffline does.
    const draft = await getDraft('42');
    const restored = await openLocalWorkbook(draft.bytes, {
        openDb: openNodeSqlite,
        title: draft.title,
        baseline: draft.baseline,
    });

    const vp = restored.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 2 });
    const a1 = vp.cells.find((c) => c.row === 0 && c.column === 0);
    const b1 = vp.cells.find((c) => c.row === 0 && c.column === 1);
    assert.equal(a1.value, 99, 'the local edit is still present after the reload');
    assert.equal(b1.value, 'keep', 'untouched cells are intact');

    // The merge diff still sees only the user's own edit (vs the original),
    // so a reconnect can merge it without resending the whole workbook.
    const changes = restored.getChanges();
    assert.equal(changes.length, 1);
    assert.equal(changes[0].sets.length, 1);
    assert.equal(changes[0].sets[0].row, 0);
    assert.equal(changes[0].sets[0].column, 0);
    assert.equal(changes[0].sets[0].value, 99);

    restored.close();
});
