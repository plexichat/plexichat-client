import test from 'node:test';
import assert from 'node:assert/strict';

import { openDbFromBytes, getSqlite3 } from '../../src/js/suite/apps/plexisum/sqlite-wasm.js';
import { readSheets, readViewport, writeCell, clearCell } from '../../src/js/suite/apps/plexisum/plexisum-file.js';

const SCHEMA = `
CREATE TABLE sum_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sum_sheets (id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE sum_cells (sheet_id TEXT NOT NULL, row_index INTEGER NOT NULL, column_index INTEGER NOT NULL, value_type TEXT NOT NULL, value_json TEXT, formula TEXT, style_json TEXT, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (sheet_id, row_index, column_index));
CREATE TABLE sum_operations (operation_id TEXT PRIMARY KEY, actor_id INTEGER NOT NULL, base_revision INTEGER NOT NULL, result_revision INTEGER NOT NULL, operation_type TEXT NOT NULL, payload_json TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE sum_freeze (sheet_id TEXT PRIMARY KEY, freeze_rows INTEGER NOT NULL DEFAULT 0, freeze_columns INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sum_validations (id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL, row_start INTEGER NOT NULL, row_end INTEGER NOT NULL, column_start INTEGER NOT NULL, column_end INTEGER NOT NULL, rule_type TEXT NOT NULL, criteria_json TEXT NOT NULL, allow_blank INTEGER NOT NULL DEFAULT 1, message TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE sum_conditional_formats (id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL, row_start INTEGER NOT NULL, row_end INTEGER NOT NULL, column_start INTEGER NOT NULL, column_end INTEGER NOT NULL, rule_type TEXT NOT NULL, criteria_json TEXT NOT NULL, style_json TEXT NOT NULL, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
`;

function makeDbBytes() {
    return getSqlite3().then((sqlite3) => {
        const db = new sqlite3.oo1.DB(':memory:');
        db.exec(SCHEMA);
        db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '99')");
        db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Local', 0, 0, 1, 1)");
        db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '42', NULL, NULL, 1, 1)");
        const bytes = sqlite3.capi.sqlite3_js_db_export(db.pointer, 'main');
        db.close();
        return bytes;
    });
}

test('opens serialized .plexisum bytes and reads via the codec', async () => {
    const bytes = await makeDbBytes();
    const db = await openDbFromBytes(bytes);
    const sheets = readSheets(db);
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].name, 'Local');

    const vp = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp.cells.length, 1);
    assert.equal(vp.cells[0].value, 42);
    db.close();
});

test('writes and clears cells against the WASM backend', async () => {
    const bytes = await makeDbBytes();
    const db = await openDbFromBytes(bytes);

    writeCell(db, 's1', { row: 5, column: 2, value: 'hello' });
    let vp = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp.cells.find((c) => c.row === 5 && c.column === 2)?.value, 'hello');

    writeCell(db, 's1', { row: 6, column: 3, value: null, formula: '1+1' });
    vp = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    const formulaCell = vp.cells.find((c) => c.row === 6 && c.column === 3);
    assert.equal(formulaCell.value_type, 'formula');
    assert.equal(formulaCell.formula, '1+1');

    clearCell(db, 's1', 5, 2);
    vp = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp.cells.find((c) => c.row === 5 && c.column === 2), undefined);

    db.close();
});

test('serialize() round-trips through the WASM backend', async () => {
    const bytes = await makeDbBytes();
    const db = await openDbFromBytes(bytes);
    writeCell(db, 's1', { row: 9, column: 9, value: 123 });
    const exported = db.serialize();
    assert.ok(exported instanceof Uint8Array);
    assert.ok(exported.length > 0);

    // Re-open the exported bytes and confirm the edit persisted.
    const db2 = await openDbFromBytes(exported);
    const vp = readViewport(db2, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp.cells.find((c) => c.row === 9 && c.column === 9)?.value, 123);
    db2.close();
    db.close();
});
