import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb, deserializeDb } from './test-db.mjs';

import { getCachedWorkbook, putCachedWorkbook, clearCachedWorkbooks } from '../../src/js/suite/apps/plexisum/local-cache.js';
import { openLocalWorkbook } from '../../src/js/suite/apps/plexisum/local-file.js';
import { COMPRESS_NONE, encodeContainer } from '../../src/js/suite/apps/plexisum/container.js';

// Node-backed SQLite adapter (no browser WASM). The local-file tests inject an
// openDb implementation so they exercise the cache → codec → file path without
// paying for (or depending on) the sqlite-wasm runtime's memory allocation.
function openNodeSqlite(dbBytes) {
    const db = deserializeDb(dbBytes);
    const run = (sql, ...params) => {
        const stmt = db.prepare(sql);
        const info = stmt.run(...params);
        return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
    };
    return {
        raw: db,
        all: (sql, ...params) => db.prepare(sql).all(...params),
        get: (sql, ...params) => db.prepare(sql).get(...params),
        run,
        exec: (sql) => db.exec(sql),
        serialize: () => serializeDb(db),
        close: () => db.close(),
    };
}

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

function buildContainerBytes() {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('created_at', '1700000000000')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Offline Sheet', 0, 0, 1, 1)");
    db.exec("INSERT INTO sum_operations (operation_id, actor_id, base_revision, result_revision, operation_type, payload_json, created_at) VALUES ('op1', 1, 0, 9, 'set_cell', '{}', 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '10', NULL, NULL, 9, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 1, 'text', '\"hello\"', NULL, NULL, 9, 1)");
    const bytes = serializeDb(db);
    db.close();
    return encodeContainer(bytes, { compression: COMPRESS_NONE });
}

beforeEach(async () => {
    await clearCachedWorkbooks();
});

test('cold-open reaches workbook data through cache → sqlite-wasm → plexisum-file', async () => {
    const container = await buildContainerBytes();
    // The launcher caches a freshly downloaded file keyed by workbook id + revision.
    assert.equal(await putCachedWorkbook('wb-42', 9, 'Offline workbook', container), true);

    // Mirror openCachedWorkbookOffline's data path (before it mounts the viewer).
    const cached = await getCachedWorkbook('wb-42');
    assert.ok(cached && cached.bytes, 'cache holds the container bytes');
    const handle = await openLocalWorkbook(cached.bytes, { title: cached.title, openDb: openNodeSqlite });

    assert.equal(handle.workbook.title, 'Offline workbook');
    assert.equal(String(handle.workbook.id), '42');
    assert.equal(handle.workbook.current_revision, 9);
    assert.equal(handle.workbook.sheets.length, 1);
    assert.equal(handle.workbook.sheets[0].name, 'Offline Sheet');

    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 2 });
    assert.equal(vp.cells.length, 2);
    const a1 = vp.cells.find((c) => c.row === 0 && c.column === 0);
    const b1 = vp.cells.find((c) => c.row === 0 && c.column === 1);
    assert.equal(a1.value, 10);
    assert.equal(a1.value_type, 'number');
    assert.equal(b1.value, 'hello');
    assert.equal(b1.value_type, 'text');

    handle.close();
});

test('cold-open falls back gracefully when nothing is cached', async () => {
    // openCachedWorkbookOffline returns false when getCachedWorkbook is empty.
    const cached = await getCachedWorkbook('never-cached');
    assert.equal(cached, null);
});

test('a cached workbook can be edited and re-exported without a server', async () => {
    const container = await buildContainerBytes();
    await putCachedWorkbook('wb-42', 9, 'Offline workbook', container);

    const cached = await getCachedWorkbook('wb-42');
    const handle = await openLocalWorkbook(cached.bytes, { title: cached.title, openDb: openNodeSqlite });

    // Edit locally through the handle (the same call the local viewer makes).
    handle.setCell('s1', { row: 1, column: 0, value: 99 });
    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 3, columnStart: 0, columnEnd: 2 });
    const a2 = vp.cells.find((c) => c.row === 1 && c.column === 0);
    assert.equal(a2.value, 99);

    // The exported container round-trips the edit through the codec.
    const exported = await handle.exportBytes();
    const reopened = await openLocalWorkbook(exported, { title: 're-export' });
    const vp2 = reopened.getViewport('s1', { rowStart: 0, rowEnd: 3, columnStart: 0, columnEnd: 2 });
    assert.equal(vp2.cells.find((c) => c.row === 1 && c.column === 0).value, 99);

    reopened.close();
    handle.close();
});
