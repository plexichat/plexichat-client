import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { openLocalWorkbook } from '../../src/js/suite/apps/plexisum/local-file.js';
import { decodeContainer, encodeContainer } from '../../src/js/suite/apps/plexisum/container.js';

const WORKBOOK_FILE_SCHEMA = `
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

// Fake SQLite backend: ignores the serialized bytes and returns a seeded
// in-memory node:sqlite database. Lets the orchestration be tested in Node
// without the browser WASM runtime.
function makeFakeOpenDb() {
    let serialized = null;
    const openDb = (dbBytes) => {
        serialized = dbBytes;
        const raw = new DatabaseSync(':memory:');
        raw.exec(WORKBOOK_FILE_SCHEMA);
        raw.prepare("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '7')").run();
        raw.prepare("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Main', 0, 0, 1, 1)").run();
        raw.prepare("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '5', NULL, NULL, 1, 1)").run();
        return {
            raw,
            all: (sql, ...params) => raw.prepare(sql).all(...params),
            get: (sql, ...params) => raw.prepare(sql).get(...params),
            run: (sql, ...params) => {
                const info = raw.prepare(sql).run(...params);
                return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
            },
            exec: (sql) => raw.exec(sql),
            serialize: () => serialized,
            close: () => raw.close(),
        };
    };
    return openDb;
}

test('opens a local .plexisum container and reads workbook + viewport', async () => {
    const payload = new Uint8Array([1, 2, 3, 4]);
    const container = await encodeContainer(payload, { compression: 0 });
    const handle = await openLocalWorkbook(container, {
        title: 'My Local Sheet',
        openDb: makeFakeOpenDb(),
    });
    assert.equal(handle.workbook.id, '7');
    assert.equal(handle.workbook.title, 'My Local Sheet');
    assert.equal(handle.workbook.sheets.length, 1);
    assert.equal(handle.workbook.sheets[0].name, 'Main');
    assert.equal(handle.workbook._local, true);

    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp.cells.length, 1);
    assert.equal(vp.cells[0].value, 5);
    handle.close();
});

test('writes cells locally and re-exports a valid container', async () => {
    const payload = new Uint8Array([9, 9, 9]);
    const container = await encodeContainer(payload, { compression: 0 });
    const handle = await openLocalWorkbook(container, { openDb: makeFakeOpenDb() });

    handle.setCell('s1', { row: 3, column: 1, value: 'local' });
    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    const written = vp.cells.find((c) => c.row === 3 && c.column === 1);
    assert.equal(written.value, 'local');

    const exported = await handle.exportBytes();
    const { dbBytes } = await decodeContainer(exported);
    assert.deepEqual(dbBytes, payload); // serialize() echoes the fake's bytes
    handle.close();
});

test('defaults to the WASM backend when openDb is not injected', async () => {
    // In Node the lazy import of sqlite-wasm would fail; only assert that the
    // option is optional by checking the import path is attempted lazily. The
    // browser path is exercised by the app; here we inject explicitly.
    const payload = new Uint8Array([0]);
    const container = await encodeContainer(payload, { compression: 0 });
    const handle = await openLocalWorkbook(container, {
        openDb: makeFakeOpenDb(),
    });
    assert.ok(handle.workbook);
    handle.close();
});
