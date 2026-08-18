import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb } from './test-db.mjs';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    COMPRESS_NONE,
    encodeContainer,
} = await import('../../src/js/suite/apps/plexisum/container.js');
const { openLocalWorkbook } = await import('../../src/js/suite/apps/plexisum/local-file.js');
const {
    cellKey,
    mountLocalPlexisum,
    parseClipboardGrid,
    splitTsvRow,
} = await import('../../src/js/suite/apps/plexisum/local-viewer.js');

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

function makeSeedContainer(cells = []) {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Sheet1', 0, 0, 1, 1)");
    const seed = db.prepare('INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const [row, column, value] of cells) {
        seed.run('s1', row, column, 'number', JSON.stringify(value), null, null, 1, 1);
    }
    const bytes = serializeDb(db);
    db.close();
    return encodeContainer(bytes, { compression: COMPRESS_NONE });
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

function fireMouseDown(target, opts = {}) {
    target.dispatchEvent(new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        shiftKey: opts.shiftKey || false,
        clientX: opts.clientX || 0,
        clientY: opts.clientY || 0,
    }));
}

function fireMouseMove(target, opts = {}) {
    target.dispatchEvent(new window.MouseEvent('mousemove', {
        bubbles: true,
        cancelable: true,
        clientX: opts.clientX || 0,
        clientY: opts.clientY || 0,
    }));
}

function fireMouseUp(target, opts = {}) {
    target.dispatchEvent(new window.MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
        clientX: opts.clientX || 0,
        clientY: opts.clientY || 0,
    }));
}

function fireClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

async function mountViewer(cells) {
    const containerBytes = await makeSeedContainer(cells);
    const handle = await openLocalWorkbook(containerBytes, { openDb: openNodeSqlite, title: 'Range' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = mountLocalPlexisum(host, { handle });
    const root = host.querySelector('.plexisum-local-viewer');
    const td = (row, col) => host.querySelector(`td[data-cell="${cellKey(row, col)}"]`);
    return { handle, host, view, root, td };
}

const viewportCells = (handle, bounds) => handle.getViewport('s1', {
    rowStart: bounds.rowStart, rowEnd: bounds.rowEnd, columnStart: bounds.columnStart, columnEnd: bounds.columnEnd,
}).cells.reduce((map, cell) => {
    map[`${cell.row}:${cell.column}`] = cell;
    return map;
}, {});

test('splitTsvRow and parseClipboardGrid handle tabs, newlines, and quoted cells', () => {
    assert.deepEqual(splitTsvRow('a\tb\tc'), ['a', 'b', 'c']);
    assert.deepEqual(splitTsvRow(''), ['']);
    assert.deepEqual(splitTsvRow('"tab\there"\tnext'), ['tab\there', 'next']);
    assert.deepEqual(splitTsvRow('"quote""d"'), ['quote"d']);
    assert.deepEqual(parseClipboardGrid('10\t20\n30\t40'), [['10', '20'], ['30', '40']]);
    assert.deepEqual(parseClipboardGrid('1'), [['1']]);
    assert.deepEqual(parseClipboardGrid(''), []);
    // CRLF payloads from Windows Excel paste normalize like LF.
    assert.deepEqual(parseClipboardGrid('1\t2\r\n3\t4'), [['1', '2'], ['3', '4']]);
});

test('copy of a multi-cell range pastes types and formulas at the target', async () => {
    const { handle, host } = await mountViewer([[0, 0, 10], [0, 1, 20]]);
    const formulaDb = new DatabaseSync(':memory:');
    // B2 is a formula =A1*4 (computed 40) — verify paste preserves value_type.
    const { decodeContainer } = await import('../../src/js/suite/apps/plexisum/container.js');
    const exported = await handle.exportBytes();
    const { dbBytes } = await decodeContainer(exported);
    formulaDb.deserialize(dbBytes);
    formulaDb.exec("INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('s1', 1, 1, 'formula', NULL, 'A1*4', NULL, 1, 1)");
    const withFormula = serializeDb(formulaDb);
    formulaDb.close();
    handle.close();
    host.remove();

    const containerBytes = await encodeContainer(withFormula, { compression: COMPRESS_NONE });
    const handle2 = await openLocalWorkbook(containerBytes, { openDb: openNodeSqlite, title: 'Range' });
    const host2 = document.createElement('div');
    document.body.appendChild(host2);
    const view2 = mountLocalPlexisum(host2, { handle: handle2 });
    const root2 = host2.querySelector('.plexisum-local-viewer');
    const td2 = (row, col) => host2.querySelector(`td[data-cell="${cellKey(row, col)}"]`);

    // Select A1, then shift+click B2 → A1:B2 range.
    fireMouseDown(td2(0, 0));
    fireMouseDown(td2(1, 1), { shiftKey: true });
    assert.ok(td2(0, 0).classList.contains('is-selected'));
    assert.ok(td2(1, 1).classList.contains('is-selected'), 'range selection covers B2');

    fireKeydown(root2, 'c', { ctrlKey: true });
    assert.equal(td2(0, 1).textContent, '20');

    // Paste at C1 → C1=10, D1=20, C2=blank, D2=formula A1*4 computed as 40.
    fireClick(td2(2, 0));
    fireKeydown(root2, 'v', { ctrlKey: true });

    assert.equal(td2(2, 0).textContent, '10');
    assert.equal(td2(2, 1).textContent, '20');
    assert.equal(td2(3, 1).textContent, '40', 'pasted formula computes locally');

    const cells = viewportCells(handle2, { rowStart: 0, rowEnd: 4, columnStart: 0, columnEnd: 4 });
    assert.equal(cells['2:0'].value, 10);
    assert.equal(cells['2:1'].value, 20);
    assert.equal(cells['3:1'].value_type, 'formula', 'internal paste preserves the formula type');
    assert.equal(cells['3:1'].formula, 'A1*4');

    // Undo removes the whole pasted block in one step; redo restores it.
    fireKeydown(root2, 'z', { ctrlKey: true });
    assert.equal(td2(2, 0).textContent, '', 'undo clears the pasted block');
    assert.equal(td2(3, 1).textContent, '');
    fireKeydown(root2, 'z', { ctrlKey: true, shiftKey: true });
    assert.equal(td2(2, 0).textContent, '10', 'redo re-applies the paste');
    assert.equal(td2(3, 1).textContent, '40');

    view2.dispose();
    host2.remove();
});

test('a single copied cell pasted over a range fills the whole selection', async () => {
    const { handle, host, view, root, td } = await mountViewer([[0, 0, 7]]);

    fireMouseDown(td(0, 0));
    fireKeydown(root, 'c', { ctrlKey: true });

    // Select C1:D2 and paste: the 1×1 copy tiles across the selection.
    fireMouseDown(td(2, 0));
    fireMouseDown(td(3, 1), { shiftKey: true });
    fireKeydown(root, 'v', { ctrlKey: true });

    for (const [row, col] of [[2, 0], [2, 1], [3, 0], [3, 1]]) {
        assert.equal(td(row, col).textContent, '7', `fill paste lands in ${row}:${col}`);
    }
    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 4, columnStart: 0, columnEnd: 2 });
    assert.equal(cells['2:0'].value, 7);
    assert.equal(cells['3:1'].value, 7);

    view.dispose();
    host.remove();
});

test('fill-drag replicates the selection down and right', async () => {
    const { handle, host, view, root, td } = await mountViewer([[0, 0, 10], [1, 0, 20]]);

    // Select A1:A2 (two-row source), then drag the fill handle to C1.
    fireMouseDown(td(0, 0));
    fireMouseDown(td(1, 0), { shiftKey: true });

    const fillHandle = host.querySelector('.plexisum-fill-handle');
    assert.ok(fillHandle, 'the fill handle exists');
    fireMouseDown(fillHandle);
    fireMouseMove(td(0, 1));
    fireMouseMove(td(0, 2));
    fireMouseUp(td(0, 2));

    // B1 tiles A1 (10), B2 tiles A2 (20), C1 tiles A1 (10), C2 tiles A2 (20).
    assert.equal(td(0, 1).textContent, '10');
    assert.equal(td(1, 1).textContent, '20');
    assert.equal(td(0, 2).textContent, '10');
    assert.equal(td(1, 2).textContent, '20');
    assert.equal(td(0, 0).textContent, '10', 'the source is untouched');

    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 3 });
    assert.equal(cells['0:2'].value, 10);
    assert.equal(cells['1:2'].value, 20);

    // Undo removes the filled cells in one step.
    fireKeydown(root, 'z', { ctrlKey: true });
    assert.equal(td(0, 2).textContent, '');
    assert.equal(td(0, 0).textContent, '10');

    view.dispose();
    host.remove();
});

test('shift+arrow extends the selection for range copy', async () => {
    const { handle, host, view, root, td } = await mountViewer([[0, 0, 'a'], [0, 1, 'b']]);

    fireMouseDown(td(0, 0));
    fireKeydown(root, 'ArrowRight', { shiftKey: true });
    assert.ok(td(0, 1).classList.contains('is-selected'), 'shift+arrow extends the range');

    fireKeydown(root, 'c', { ctrlKey: true });
    fireMouseDown(td(1, 0));
    fireKeydown(root, 'v', { ctrlKey: true });

    assert.equal(td(1, 0).textContent, 'a');
    assert.equal(td(1, 1).textContent, 'b');
    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 2 });
    assert.equal(cells['1:0'].value, 'a');
    assert.equal(cells['1:1'].value, 'b');

    view.dispose();
    host.remove();
});
