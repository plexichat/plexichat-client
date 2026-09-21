import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
    classifyValue,
    clearCell,
    readMeta,
    readSheets,
    readViewport,
    readWorkbook,
    writeCell,
} from '../../src/js/suite/apps/plexisum/plexisum-file.js';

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

function makeDb() {
    const db = new DatabaseSync(':memory:');
    db.exec(WORKBOOK_FILE_SCHEMA);
    // Adapter surface the codec expects.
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
        close: () => db.close(),
    };
}

function seed(db) {
    db.run("INSERT INTO sum_meta (key, value) VALUES ('format_version', '1')");
    db.run("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.run("INSERT INTO sum_meta (key, value) VALUES ('created_at', '1700000000000')");
    db.run("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Sheet1', 0, 0, 1, 1)");
    db.run("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s2', 'Sheet2', 1, 0, 1, 1)");
    db.run("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s3', 'Deleted', 2, 1, 1, 1)");
    db.run("INSERT INTO sum_operations (operation_id, actor_id, base_revision, result_revision, operation_type, payload_json, created_at) VALUES ('op1', 1, 0, 7, 'set_cell', '{}', 1)");
    db.run("INSERT INTO sum_freeze (sheet_id, freeze_rows, freeze_columns) VALUES ('s1', 1, 2)");
    db.run("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '10', NULL, '{\"bold\":true}', 1, 1)");
    db.run("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 1, 'text', '\"hello\"', NULL, NULL, 1, 1)");
    db.run("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 1, 0, 'number', '20', NULL, NULL, 1, 1)");
    db.run("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 2, 0, 'formula', NULL, '=A1*2', NULL, 1, 1)");
}

test('classifyValue infers types like the server', () => {
    assert.deepEqual(classifyValue(10), { value_type: 'number', value_json: '10', formula: null });
    assert.deepEqual(classifyValue(true), { value_type: 'boolean', value_json: 'true', formula: null });
    assert.deepEqual(classifyValue('hi'), { value_type: 'text', value_json: '"hi"', formula: null });
    assert.deepEqual(classifyValue(''), { value_type: 'blank', value_json: null, formula: null });
    assert.deepEqual(classifyValue(null), { value_type: 'blank', value_json: null, formula: null });
    assert.deepEqual(classifyValue(null, '=1+1'), { value_type: 'formula', value_json: null, formula: '=1+1' });
});

test('reads meta, sheets, and workbook shape', () => {
    const db = makeDb();
    seed(db);
    const meta = readMeta(db);
    assert.equal(meta.workbook_id, '42');
    const sheets = readSheets(db);
    assert.deepEqual(sheets.map((s) => s.name), ['Sheet1', 'Sheet2']);
    const workbook = readWorkbook(db, { title: 'Local' });
    assert.equal(workbook.id, '42');
    assert.equal(workbook.title, 'Local');
    assert.equal(workbook.current_revision, 7);
    assert.equal(workbook.sheets.length, 2);
    assert.equal(workbook.my_permissions.can_edit, true);
    db.close();
});

test('reads a viewport with cells, freeze, and dimensions', () => {
    const db = makeDb();
    seed(db);
    const vp = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp.row_count, 3);
    assert.equal(vp.column_count, 2);
    assert.equal(vp.freeze.freeze_rows, 1);
    assert.equal(vp.freeze.freeze_columns, 2);
    assert.equal(vp.cells.length, 4);
    const a1 = vp.cells.find((c) => c.row === 0 && c.column === 0);
    assert.equal(a1.value, 10);
    assert.deepEqual(a1.style, { bold: true });
    const a3 = vp.cells.find((c) => c.row === 2 && c.column === 0);
    assert.equal(a3.value_type, 'formula');
    assert.equal(a3.formula, '=A1*2');
    db.close();
});

test('applies filters to produce hidden rows', () => {
    const db = makeDb();
    seed(db);
    const vp = readViewport(db, 's1', {
        rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10,
        filters: [{ column: 0, operator: 'gte', value: 20 }],
    });
    // Rows with column-0 values >= 20: row 1 (20). Rows 0 (10) and 2 (formula) hidden.
    assert.deepEqual(vp.hidden_rows, [0, 2]);
    db.close();
});

test('drops a filter criterion whose operator is not an operator', () => {
    // Only the ten documented operators are valid (api/schemas/sum.py), and
    // the server drops a criterion that names anything else. A *value type*
    // such as "number" is not an operator: it used to be accepted here, and
    // matchesFilter then fell through its operator chain and reported a match
    // for every numeric cell, so the filter hid nothing at all.
    const db = makeDb();
    seed(db);
    const vp = readViewport(db, 's1', {
        rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10,
        filters: [{ column: 0, operator: 'number', value: 10 }],
    });
    assert.deepEqual(vp.filters, []);
    assert.deepEqual(vp.hidden_rows, []);
    db.close();
});

test('filters a column a row has no cell in', () => {
    // A row can hold cells in other columns and none in the filtered one.
    // comparableValue dereferenced the missing cell, so the viewport read
    // threw as soon as a filter named a column some row does not fill; the
    // server reads the missing cell as a blank and hides the row.
    const db = makeDb();
    seed(db);
    const vp = readViewport(db, 's1', {
        rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10,
        filters: [{ column: 1, operator: 'eq', value: 'hello' }],
    });
    // Only row 0 has a B cell, and it holds "hello"; rows 1 and 2 have none.
    assert.deepEqual(vp.hidden_rows, [1, 2]);
    // An empty cell is what is_empty looks for.
    const vp2 = readViewport(db, 's1', {
        rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10,
        filters: [{ column: 1, operator: 'is_empty' }],
    });
    assert.deepEqual(vp2.hidden_rows, [0]);
    db.close();
});

test('reads a numeric filter operand the way the server does', () => {
    // Number() and the server's float() disagreed about which text is a
    // number: "0x10" was 16 here and nothing there, a whitespace-only value
    // was 0 here and nothing there, and a boolean compared as text here and
    // as 1/0 there. Both sides now read the same decimal rule, and two
    // operands that both read as numbers compare as numbers even when one of
    // them arrived as the text the filter input holds.
    const db = makeDb();
    seed(db);
    writeCell(db, 's1', { row: 5, column: 0, value: 2.5 });
    writeCell(db, 's1', { row: 6, column: 0, value: '2.50' });
    writeCell(db, 's1', { row: 7, column: 0, value: '0x10' });
    writeCell(db, 's1', { row: 8, column: 0, value: '  ' });
    writeCell(db, 's1', { row: 9, column: 0, value: true });
    const hiddenFor = (filter) => readViewport(db, 's1', {
        rowStart: 5, rowEnd: 10, columnStart: 0, columnEnd: 1,
        filters: [filter],
    }).hidden_rows;
    // A text cell that reads as a number compares numerically, so "2.50"
    // equals 2.5 and a boolean is 1 for a numeric operand.
    assert.deepEqual(hiddenFor({ column: 0, operator: 'eq', value: '2.5' }), [7, 8, 9]);
    assert.deepEqual(hiddenFor({ column: 0, operator: 'eq', value: 1 }), [5, 6, 7, 8]);
    // "0x10" and "  " are not numbers, so an ordering filter has nothing to
    // compare: they used to be read as 16 and 0.
    assert.deepEqual(hiddenFor({ column: 0, operator: 'lt', value: '0x10' }), [5, 6, 7, 8, 9]);
    assert.deepEqual(hiddenFor({ column: 0, operator: 'gt', value: '  ' }), [5, 6, 7, 8, 9]);
    // A number still compares as a number, and so does the text that reads
    // as the same number.
    assert.deepEqual(hiddenFor({ column: 0, operator: 'gte', value: 2.5 }), [7, 8, 9]);
    assert.deepEqual(hiddenFor({ column: 0, operator: 'gt', value: 2.5 }), [5, 6, 7, 8, 9]);
    assert.deepEqual(hiddenFor({ column: 0, operator: 'contains', value: '2' }), [7, 8, 9]);
    db.close();
});

test('writes and clears cells', () => {
    const db = makeDb();
    seed(db);
    const rev = writeCell(db, 's1', { row: 5, column: 3, value: 'new', style: { italic: true } });
    assert.equal(rev, 8);
    const vp = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    const cell = vp.cells.find((c) => c.row === 5 && c.column === 3);
    assert.equal(cell.value, 'new');
    assert.deepEqual(cell.style, { italic: true });
    clearCell(db, 's1', 5, 3);
    const vp2 = readViewport(db, 's1', { rowStart: 0, rowEnd: 10, columnStart: 0, columnEnd: 10 });
    assert.equal(vp2.cells.find((c) => c.row === 5 && c.column === 3), undefined);
    db.close();
});
