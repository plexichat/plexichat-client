import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb } from './test-db.mjs';

import { encodeContainer, COMPRESS_NONE } from '../../src/js/suite/apps/plexisum/container.js';
import { openLocalWorkbook } from '../../src/js/suite/apps/plexisum/local-file.js';
import {
    computeSheetDiff,
    cellSignature,
} from '../../src/js/suite/apps/plexisum/plexisum-file.js';
import { isServerWorkbookId, syncLocalToServer } from '../../src/js/suite/apps/plexisum/merge.js';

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

function makeSeedBytes() {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Main', 0, 0, 1, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '5', NULL, NULL, 1, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 1, 'text', '\"keep me\"', NULL, NULL, 1, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 1, 0, 'text', '\"delete me\"', NULL, NULL, 1, 1)");
    const bytes = serializeDb(db);
    db.close();
    return encodeContainer(bytes, { compression: COMPRESS_NONE });
}

function cell(row, column, value_type, value, formula = null) {
    return { row, column, value_type, value, formula, style: null, revision: 0 };
}

test('isServerWorkbookId accepts numeric ids and rejects local placeholders', () => {
    assert.equal(isServerWorkbookId('42'), true);
    assert.equal(isServerWorkbookId(42), true);
    assert.equal(isServerWorkbookId('local'), false);
    assert.equal(isServerWorkbookId(''), false);
    assert.equal(isServerWorkbookId(null), false);
    assert.equal(isServerWorkbookId('abc'), false);
});

test('computeSheetDiff reports sets, clears, and ignores unchanged cells', () => {
    const baseline = [
        cell(0, 0, 'number', 5),
        cell(0, 1, 'text', 'unchanged'),
        cell(1, 0, 'text', 'gone'),
    ];
    const current = [
        cell(0, 0, 'number', 10),
        cell(0, 1, 'text', 'unchanged'),
        cell(2, 2, 'boolean', true),
    ];
    const { sets, clears } = computeSheetDiff(baseline, current);

    assert.deepEqual(sets.map((c) => [c.row, c.column]), [[0, 0], [2, 2]]);
    assert.deepEqual(sets[0].value, 10);
    assert.deepEqual(sets[1].value, true);
    assert.deepEqual(clears, [{ row: 1, column: 0 }]);
});

test('cellSignature distinguishes value types with the same text', () => {
    assert.notEqual(
        cellSignature(cell(0, 0, 'number', 5)),
        cellSignature(cell(0, 0, 'text', '5')),
    );
    assert.notEqual(
        cellSignature(cell(0, 0, 'formula', null, 'A1')),
        cellSignature(cell(0, 0, 'blank', null)),
    );
    assert.equal(
        cellSignature(cell(0, 0, 'text', 'x')),
        cellSignature(cell(0, 0, 'text', 'x')),
    );
});

test('handle.getChanges diffs edits made through the local handle', async () => {
    const container = await makeSeedBytes();
    const handle = await openLocalWorkbook(container, { openDb: openNodeSqlite, title: 'Merge me' });

    assert.equal(handle.hasChanges(), false);
    assert.equal(handle.getChanges().length, 0);

    // Edit A1, add a formula at C1, and clear B1 (which held "delete me").
    handle.setCell('s1', { row: 0, column: 0, value: 99 });
    handle.setCell('s1', { row: 2, column: 2, value: null, formula: 'A1*2' });
    handle.clearCell('s1', 1, 0);

    const changes = handle.getChanges();
    assert.equal(changes.length, 1);
    const sheet = changes[0];
    assert.equal(String(sheet.sheet_id), 's1');

    const setCoords = sheet.sets.map((c) => `${c.row}:${c.column}`).sort();
    assert.deepEqual(setCoords, ['0:0', '2:2']);
    const formula = sheet.sets.find((c) => c.row === 2 && c.column === 2);
    assert.equal(formula.value_type, 'formula');
    assert.equal(formula.formula, 'A1*2');
    assert.deepEqual(sheet.clears, [{ row: 1, column: 0 }]);

    // The untouched B1 text cell is not part of the diff.
    assert.equal(sheet.sets.some((c) => c.row === 0 && c.column === 1), false);
    handle.close();
});

function makeHandle(id = '42', changes = []) {
    return { workbook: { id }, getChanges: () => changes };
}

test('syncLocalToServer merges sets and clears as set_cell operations', async () => {
    const calls = [];
    let revision = 7;
    const handle = makeHandle('42', [
        {
            sheet_id: 's1',
            sets: [cell(0, 0, 'number', 99), cell(2, 2, 'formula', null, 'A1*2')],
            clears: [{ row: 1, column: 0 }],
        },
    ]);

    const result = await syncLocalToServer(handle, {
        getWorkbook: async () => ({ current_revision: revision }),
        applyOperation: async (workbookId, sheetId, payload) => {
            calls.push({ workbookId, sheetId, payload });
            revision += 1;
            return { operation_id: payload.operation_id, revision, replayed: false };
        },
    });

    assert.equal(result.synced, true);
    assert.equal(result.noop, false);
    assert.equal(result.revision, 8);
    assert.deepEqual(result.applied, { sheets: 1, cells: 3 });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].workbookId, '42');
    assert.equal(calls[0].sheetId, 's1');
    assert.equal(calls[0].payload.operation_type, 'set_cell');
    assert.equal(calls[0].payload.base_revision, 7);

    const byKey = new Map(calls[0].payload.cells.map((c) => [`${c.row}:${c.column}`, c]));
    assert.equal(byKey.get('0:0').value_type, 'number');
    assert.equal(byKey.get('0:0').value, 99);
    assert.equal(byKey.get('2:2').value_type, 'formula');
    assert.equal(byKey.get('2:2').formula, 'A1*2');
    // Cleared coordinate is emitted as a blank set-cell.
    assert.equal(byKey.get('1:0').value_type, 'blank');
    assert.equal(byKey.get('1:0').value, null);
});

test('syncLocalToServer is a no-op when there are no local edits', async () => {
    let applyCalls = 0;
    const handle = makeHandle('42', []);
    const result = await syncLocalToServer(handle, {
        getWorkbook: async () => ({ current_revision: 3 }),
        applyOperation: async () => { applyCalls += 1; return { revision: 4 }; },
    });
    assert.equal(result.synced, true);
    assert.equal(result.noop, true);
    assert.equal(applyCalls, 0);
});

test('syncLocalToServer reports unlinked workbooks without calling the server', async () => {
    let applyCalls = 0;
    const result = await syncLocalToServer(makeHandle('local', [
        { sheet_id: 's1', sets: [cell(0, 0, 'number', 1)], clears: [] },
    ]), {
        getWorkbook: async () => ({ current_revision: 0 }),
        applyOperation: async () => { applyCalls += 1; return { revision: 1 }; },
    });
    assert.equal(result.synced, false);
    assert.equal(result.reason, 'unlinked');
    assert.equal(applyCalls, 0);
});

test('syncLocalToServer retries once on a 409 conflict with the fresh revision', async () => {
    const attempts = [];
    let freshRevision = 7;
    const handle = makeHandle('42', [
        { sheet_id: 's1', sets: [cell(0, 0, 'number', 7)], clears: [] },
    ]);

    const result = await syncLocalToServer(handle, {
        getWorkbook: async () => ({ current_revision: freshRevision }),
        applyOperation: async (_wb, _sheet, payload) => {
            attempts.push(payload.base_revision);
            if (attempts.length === 1) {
                // Another writer advanced the revision after our first read.
                freshRevision = 12;
                return { error: { code: 409, message: 'Workbook revision is 12' } };
            }
            return { operation_id: payload.operation_id, revision: 13, replayed: false };
        },
    });

    assert.equal(result.synced, true);
    assert.equal(result.revision, 13);
    assert.deepEqual(attempts, [7, 12]);
});

test('syncLocalToServer surfaces a server-unavailable error', async () => {
    const handle = makeHandle('42', [
        { sheet_id: 's1', sets: [cell(0, 0, 'number', 7)], clears: [] },
    ]);
    const result = await syncLocalToServer(handle, {
        getWorkbook: async () => ({ error: { code: 503, message: 'down' } }),
        applyOperation: async () => ({ revision: 1 }),
    });
    assert.equal(result.synced, false);
    assert.equal(result.reason, 'server_unavailable');
    assert.equal(result.message, 'down');
});
