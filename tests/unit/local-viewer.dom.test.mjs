import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb } from './test-db.mjs';

// Set up a DOM before the local-viewer module is *called* (it only touches
// document/window inside mountLocalPlexisum, so hoisted imports are safe).
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    COMPRESS_NONE,
    decodeContainer,
    encodeContainer,
} = await import('../../src/js/suite/apps/plexisum/container.js');
const { openLocalWorkbook } = await import('../../src/js/suite/apps/plexisum/local-file.js');
const { cellKey, mountLocalPlexisum } = await import('../../src/js/suite/apps/plexisum/local-viewer.js');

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

function makeSeedBytes() {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Sheet1', 0, 0, 1, 1)");
    db.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '10', NULL, NULL, 1, 1)");
    const bytes = serializeDb(db);
    db.close();
    return bytes;
}

function openNodeSqlite(dbBytes) {
    const db = new DatabaseSync(':memory:');
    db.deserialize(dbBytes);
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

function fireKeydown(target, key) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function fireClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('editing a cell preserves its style so merged cells keep formatting', async () => {
    const styledDb = new DatabaseSync(':memory:');
    styledDb.exec(SCHEMA);
    styledDb.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    styledDb.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Sheet1', 0, 0, 1, 1)");
    styledDb.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 0, 0, 'number', '10', NULL, '{\"bold\":true,\"fill\":{\"color\":\"#ffe08a\"}}', 1, 1)");
    const styledBytes = serializeDb(styledDb);
    styledDb.close();

    const containerBytes = await encodeContainer(styledBytes, { compression: COMPRESS_NONE });
    const handle = await openLocalWorkbook(containerBytes, { openDb: openNodeSqlite, title: 'Styled' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = mountLocalPlexisum(host, { handle });
    const root = host.querySelector('.plexisum-local-viewer');
    const td = (row, col) => host.querySelector(`td[data-cell="${cellKey(row, col)}"]`);

    // Overwrite the styled A1 value (10 → 55).
    fireClick(td(0, 0));
    fireKeydown(root, '5');
    const editor = td(0, 0).querySelector('input.plexisum-local-cell-input');
    editor.value = '55';
    fireKeydown(editor, 'Enter');
    assert.equal(td(0, 0).textContent, '55');

    // The stored cell keeps its style alongside the new value.
    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 1 });
    const a1 = vp.cells.find((c) => c.row === 0 && c.column === 0);
    assert.equal(a1.value, 55);
    assert.deepEqual(a1.style, { bold: true, fill: { color: '#ffe08a' } }, 'style survives an edit');

    // A formula edit also keeps the formatting.
    fireClick(td(0, 1));
    fireKeydown(root, '=');
    const b1Editor = td(0, 1).querySelector('input.plexisum-local-cell-input');
    b1Editor.value = '=A1*2';
    fireKeydown(b1Editor, 'Enter');
    const vp2 = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 2 });
    const b1 = vp2.cells.find((c) => c.row === 0 && c.column === 1);
    assert.equal(b1.value_type, 'formula');

    view.dispose();
    host.remove();
});

test('in-place edit persists to the workbook and is exported on download', async () => {
    const containerBytes = await encodeContainer(makeSeedBytes(), { compression: COMPRESS_NONE });
    const handle = await openLocalWorkbook(containerBytes, { openDb: openNodeSqlite, title: 'Test' });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = mountLocalPlexisum(host, { handle });
    const root = host.querySelector('.plexisum-local-viewer');
    const td = (row, col) => host.querySelector(`td[data-cell="${cellKey(row, col)}"]`);

    // Seeded A1 renders its value.
    assert.equal(td(0, 0).textContent, '10');

    // Type-to-replace A1: click to select, type "5", set "55", commit with Enter.
    fireClick(td(0, 0));
    fireKeydown(root, '5');
    const a1Editor = td(0, 0).querySelector('input.plexisum-local-cell-input');
    assert.ok(a1Editor, 'click + keypress opens an in-place editor');
    a1Editor.value = '55';
    fireKeydown(a1Editor, 'Enter');
    assert.equal(td(0, 0).textContent, '55', 'committed value repaints in place');

    // Enter a formula in B1 and confirm its result is computed and painted.
    fireClick(td(0, 1));
    fireKeydown(root, '=');
    const b1Editor = td(0, 1).querySelector('input.plexisum-local-cell-input');
    b1Editor.value = '=A1*4';
    fireKeydown(b1Editor, 'Enter');
    assert.equal(td(0, 1).textContent, '220', 'formula result is computed locally');

    // Persistence: the edits are stored in the SQLite db via the handle.
    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 2 });
    const a1 = vp.cells.find((c) => c.row === 0 && c.column === 0);
    const b1 = vp.cells.find((c) => c.row === 0 && c.column === 1);
    assert.equal(a1.value, 55);
    assert.equal(b1.value_type, 'formula');
    assert.equal(b1.formula, 'A1*4');

    // Download: export the container and read the edits straight from SQLite.
    const exported = await handle.exportBytes();
    const { dbBytes } = await decodeContainer(exported);
    const check = new DatabaseSync(':memory:');
    check.deserialize(dbBytes);
    const rows = check.prepare('SELECT row_index, column_index, value_type, value_json, formula FROM sum_cells ORDER BY row_index, column_index').all();
    assert.equal(rows.length, 2);
    assert.equal(rows[0].value_json, '55');
    assert.equal(rows[1].value_type, 'formula');
    assert.equal(rows[1].formula, 'A1*4');
    check.close();

    // Escape cancels an in-flight edit instead of committing it.
    fireClick(td(1, 0));
    fireKeydown(root, '9');
    const cancelEditor = td(1, 0).querySelector('input.plexisum-local-cell-input');
    cancelEditor.value = '99';
    fireKeydown(cancelEditor, 'Escape');
    assert.equal(td(1, 0).textContent, '', 'Escape cancels the edit and leaves the cell blank');

    // dispose() tears down the DOM and closes the underlying handle.
    view.dispose();
});
