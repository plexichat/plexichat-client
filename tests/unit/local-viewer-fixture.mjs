/**
 * Shared fixture for the local PlexiSum viewer tests.
 *
 * happy-dom and the workbook modules must see `window` before they load, so the
 * globals are installed here at import time and the app modules are pulled in
 * with a top-level await.
 *
 * The viewer renders the whole 500 x 26 grid on every mount (13 000 <td>
 * nodes, ~300 MB of happy-dom heap), so a test file that mounts many viewers
 * costs hundreds of MB per mount. Keep a file to at most two mounts; the
 * runner's per-file peak then stays around 700 MB instead of 1.6 GB.
 */
import { Window } from 'happy-dom';
import { DatabaseSync } from 'node:sqlite';
import { serializeDb, deserializeDb } from './test-db.mjs';

export const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

export const {
    COMPRESS_NONE,
    encodeContainer,
} = await import('../../src/js/suite/apps/plexisum/container.js');
export const { openLocalWorkbook } = await import('../../src/js/suite/apps/plexisum/local-file.js');
export const {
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

export function openNodeSqlite(dbBytes) {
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

/**
 * A seed cell is either `[row, column, value]` (a number) or a descriptor
 * `{ row, column, valueType, value?, formula? }` for anything else.
 */
function normalizeSeed(cell) {
    if (Array.isArray(cell)) {
        const [row, column, value] = cell;
        return { row, column, valueType: 'number', valueJson: JSON.stringify(value), formula: null };
    }
    const { row, column, valueType = 'number', value = null, formula = null } = cell;
    return { row, column, valueType, valueJson: value === null ? null : JSON.stringify(value), formula };
}

export function makeSeedContainer(cells = []) {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '42')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('s1', 'Sheet1', 0, 0, 1, 1)");
    const seed = db.prepare('INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const cell of cells) {
        const { row, column, valueType, valueJson, formula } = normalizeSeed(cell);
        seed.run('s1', row, column, valueType, valueJson, formula, null, 1, 1);
    }
    const bytes = serializeDb(db);
    db.close();
    return encodeContainer(bytes, { compression: COMPRESS_NONE });
}

export function fireKeydown(target, key, opts = {}) {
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

export function fireMouseDown(target, opts = {}) {
    target.dispatchEvent(new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        shiftKey: opts.shiftKey || false,
        clientX: opts.clientX || 0,
        clientY: opts.clientY || 0,
    }));
}

export function fireMouseMove(target, opts = {}) {
    target.dispatchEvent(new window.MouseEvent('mousemove', {
        bubbles: true,
        cancelable: true,
        clientX: opts.clientX || 0,
        clientY: opts.clientY || 0,
    }));
}

export function fireMouseUp(target, opts = {}) {
    target.dispatchEvent(new window.MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
        clientX: opts.clientX || 0,
        clientY: opts.clientY || 0,
    }));
}

export function fireClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

export async function mountViewer(cells) {
    const containerBytes = await makeSeedContainer(cells);
    const handle = await openLocalWorkbook(containerBytes, { openDb: openNodeSqlite, title: 'Range' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = mountLocalPlexisum(host, { handle });
    const root = host.querySelector('.plexisum-local-viewer');
    const td = (row, col) => host.querySelector(`td[data-cell="${cellKey(row, col)}"]`);
    return { handle, host, view, root, td };
}

export const viewportCells = (handle, bounds) => handle.getViewport('s1', {
    rowStart: bounds.rowStart, rowEnd: bounds.rowEnd, columnStart: bounds.columnStart, columnEnd: bounds.columnEnd,
}).cells.reduce((map, cell) => {
    map[`${cell.row}:${cell.column}`] = cell;
    return map;
}, {});
