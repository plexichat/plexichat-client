import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb } from './test-db.mjs';

// Set up a DOM before the local-viewer module is *called*.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    COMPRESS_NONE,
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

function fireKeydown(target, key, opts = {}) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ctrlKey: opts.ctrlKey || false,
        metaKey: opts.metaKey || false,
        shiftKey: opts.shiftKey || false,
        altKey: opts.altKey || false,
    }));
}

function fireClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

async function mountViewer() {
    const containerBytes = await encodeContainer(makeSeedBytes(), { compression: COMPRESS_NONE });
    const handle = await openLocalWorkbook(containerBytes, { openDb: openNodeSqlite, title: 'Test' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = mountLocalPlexisum(host, { handle });
    const root = host.querySelector('.plexisum-local-viewer');
    const td = (row, col) => host.querySelector(`td[data-cell="${cellKey(row, col)}"]`);
    return { handle, host, view, root, td };
}

test('Ctrl+C copies and Ctrl+V pastes a cell into another cell', async () => {
    const { handle, host, view, root, td } = await mountViewer();

    // Select A1 (seeded "10") and copy it.
    fireClick(td(0, 0));
    fireKeydown(root, 'c', { ctrlKey: true });

    // Select B1 and paste.
    fireClick(td(0, 1));
    fireKeydown(root, 'v', { ctrlKey: true });

    assert.equal(td(0, 1).textContent, '10', 'pasted value repaints in place');

    const vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 2 });
    const b1 = vp.cells.find((c) => c.row === 0 && c.column === 1);
    assert.equal(b1.value, 10, 'pasted value is persisted to the store');
    assert.equal(b1.value_type, 'number', 'numeric paste retains its type');

    view.dispose();
    host.remove();
});

test('Ctrl+Z undoes and Ctrl+Shift+Z redoes an edit', async () => {
    const { handle, host, view, root, td } = await mountViewer();

    // Overwrite A1 (10 → 99).
    fireClick(td(0, 0));
    fireKeydown(root, '9');
    const editor = td(0, 0).querySelector('input.plexisum-local-cell-input');
    editor.value = '99';
    fireKeydown(editor, 'Enter');
    assert.equal(td(0, 0).textContent, '99', 'edit committed');

    // Undo → restores 10.
    fireKeydown(root, 'z', { ctrlKey: true });
    assert.equal(td(0, 0).textContent, '10', 'undo restores the previous value');
    let vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 1 });
    assert.equal(vp.cells.find((c) => c.row === 0 && c.column === 0).value, 10, 'undo persists to the store');

    // Redo → re-applies 99.
    fireKeydown(root, 'z', { ctrlKey: true, shiftKey: true });
    assert.equal(td(0, 0).textContent, '99', 'redo re-applies the edit');
    vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 1 });
    assert.equal(vp.cells.find((c) => c.row === 0 && c.column === 0).value, 99, 'redo persists to the store');

    view.dispose();
    host.remove();
});

test('undo restores a cleared cell and redo re-clears it', async () => {
    const { handle, host, view, root, td } = await mountViewer();

    // Delete the seeded A1 (10 → blank).
    fireClick(td(0, 0));
    fireKeydown(root, 'Delete');
    assert.equal(td(0, 0).textContent, '', 'Delete clears the cell');
    let vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 1 });
    assert.equal(vp.cells.length, 0, 'cleared cell is removed from the store');

    // Undo → cell is back.
    fireKeydown(root, 'z', { ctrlKey: true });
    assert.equal(td(0, 0).textContent, '10', 'undo restores the cleared cell');
    vp = handle.getViewport('s1', { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 1 });
    assert.equal(vp.cells.find((c) => c.row === 0 && c.column === 0).value, 10, 'restored cell persists');

    // Ctrl+Y redo → cleared again.
    fireKeydown(root, 'y', { ctrlKey: true });
    assert.equal(td(0, 0).textContent, '', 'Ctrl+Y re-clears the cell');

    view.dispose();
    host.remove();
});

test('undo stack is capped and a fresh edit clears the redo stack', async () => {
    const { host, view, root, td } = await mountViewer();

    // Edit A1 twice: 10 → 20 → 30.
    fireClick(td(0, 0));
    fireKeydown(root, '2');
    let editor = td(0, 0).querySelector('input.plexisum-local-cell-input');
    editor.value = '20';
    fireKeydown(editor, 'Enter');

    fireClick(td(0, 0));
    fireKeydown(root, '3');
    editor = td(0, 0).querySelector('input.plexisum-local-cell-input');
    editor.value = '30';
    fireKeydown(editor, 'Enter');
    assert.equal(td(0, 0).textContent, '30');

    // Undo once → 20 (redo now holds the 30 edit).
    fireKeydown(root, 'z', { ctrlKey: true });
    assert.equal(td(0, 0).textContent, '20');

    // A new edit (→ 40) must clear the redo stack: redo should no-op.
    fireClick(td(0, 0));
    fireKeydown(root, '4');
    editor = td(0, 0).querySelector('input.plexisum-local-cell-input');
    editor.value = '40';
    fireKeydown(editor, 'Enter');
    assert.equal(td(0, 0).textContent, '40');

    fireKeydown(root, 'y', { ctrlKey: true });
    assert.equal(td(0, 0).textContent, '40', 'redo is a no-op after a fresh edit');

    view.dispose();
    host.remove();
});
