/**
 * Local ``.plexisum`` file open/read/write orchestration.
 *
 * Ties together the container codec, the SQLite backend, and the file codec so
 * a ``.plexisum`` file can be opened and edited entirely in the browser — no
 * server, no upload. ``openDb`` is injectable for tests; in the browser it
 * lazily loads the SQLite-WASM backend.
 */

import { decodeContainer, encodeContainer } from './container.js';
import {
    clearCell,
    computeSheetDiff,
    readAllCells,
    readViewport,
    readWorkbook,
    serializeDatabase,
    writeCell,
} from './plexisum-file.js';

/**
 * Open a ``.plexisum`` file (container bytes) locally.
 * @param {Uint8Array|ArrayBuffer} bytes raw container bytes (from a file picker
 *   or the local cache)
 * @param {{title?: string, openDb?: (dbBytes: Uint8Array) => Promise<Object>}} [options]
 * @returns {Promise<{workbook: Object, db: Object, getViewport: Function,
 *   setCell: Function, clearCell: Function, exportBytes: Function, close: Function}>}
 */
export async function openLocalWorkbook(bytes, options = {}) {
    let openDb = options.openDb;
    if (!openDb) {
        const wasm = await import('./sqlite-wasm.js');
        openDb = wasm.openDbFromBytes;
    }
    const { dbBytes } = await decodeContainer(bytes);
    const db = await openDb(dbBytes);
    const workbook = readWorkbook(db, { title: options.title });

    // Snapshot every cell at open time so later local edits can be diffed and
    // merged back to the server without resending the whole workbook.
    const baseline = new Map();
    for (const sheet of workbook.sheets) {
        baseline.set(String(sheet.id), readAllCells(db, sheet.id));
    }

    const handle = {
        workbook,
        db,
        getViewport: (sheetId, bounds) => readViewport(db, sheetId, bounds),
        setCell: (sheetId, cell) => writeCell(db, sheetId, cell),
        clearCell: (sheetId, row, column) => clearCell(db, sheetId, row, column),
        /**
         * Per-sheet set/clear delta between the open-time baseline and the
         * current SQLite state. ``sets`` are full cell payloads; ``clears``
         * are ``{row, column}`` coordinates whose cells were deleted locally.
         */
        getChanges() {
            const changes = [];
            for (const sheet of workbook.sheets) {
                const before = baseline.get(String(sheet.id)) || [];
                const after = readAllCells(db, sheet.id);
                const { sets, clears } = computeSheetDiff(before, after);
                if (sets.length || clears.length) {
                    changes.push({
                        sheet_id: sheet.id,
                        sheet_name: sheet.name,
                        sets,
                        clears,
                    });
                }
            }
            return changes;
        },
        hasChanges() {
            return this.getChanges().length > 0;
        },
        async exportBytes() {
            return encodeContainer(serializeDatabase(db));
        },
        close() {
            db.close();
        },
    };
    return handle;
}
