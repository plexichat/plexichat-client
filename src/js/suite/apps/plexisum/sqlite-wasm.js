/**
 * Browser SQLite backend for the ``.plexisum`` codec.
 *
 * Opens a SQLite database from raw serialized bytes in-memory (no server, no
 * OPFS) using ``@sqlite.org/sqlite-wasm``, exposing the same ``db`` surface the
 * ``plexisum-file.js`` codec expects:
 *
 *     { all, get, run, exec, serialize, close }
 *
 * This module is browser-only: it pulls in the SQLite WASM binary and must be
 * imported lazily (never from Node test files).
 */

import initSqlite3 from '@sqlite.org/sqlite-wasm';

let sqlite3Promise = null;

/** Initialise the SQLite WASM runtime once and cache it. */
export async function getSqlite3() {
    if (!sqlite3Promise) {
        sqlite3Promise = initSqlite3();
    }
    return sqlite3Promise;
}

// SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE: SQLite takes
// ownership of the buffer, may grow it, and frees it when the db closes.
const DESERIALIZE_FLAGS = 0x0001 | 0x0002;

/**
 * Wrap a ``sqlite3.oo1.DB`` with the codec's expected surface.
 * Exported so the adapter can be exercised against a fake runtime in tests.
 * @param {Object} sqlite3
 * @param {Object} db
 */
export function wrapDb(sqlite3, db) {
    return {
        raw: db,
        all(sql, ...params) {
            return params.length ? db.selectObjects(sql, params) : db.selectObjects(sql);
        },
        get(sql, ...params) {
            return params.length ? db.selectObject(sql, params) : db.selectObject(sql);
        },
        run(sql, ...params) {
            const stmt = db.prepare(sql);
            try {
                // The oo1 ``bind()`` treats a zero-length array as a bind
                // attempt and throws on statements with no parameters.
                if (params.length) stmt.bind(params);
                stmt.stepFinalize();
                return {
                    changes: Number(db.changes()) || 0,
                    lastInsertRowid: Number(sqlite3.capi.sqlite3_last_insert_rowid(db.pointer)) || 0,
                };
            } finally {
                stmt.finalize();
            }
        },
        exec(sql) {
            db.exec(sql);
        },
        serialize() {
            return sqlite3.capi.sqlite3_js_db_export(db.pointer, 'main');
        },
        close() {
            db.close();
        },
    };
}

/**
 * Open a ``.plexisum`` SQLite database from its raw serialized bytes.
 * @param {Uint8Array|ArrayBuffer} bytes raw SQLite serialization (the decoded
 *   container body)
 * @param {Object} [sqlite3] injectable runtime (defaults to the real WASM);
 *   used by tests to substitute a fake.
 * @returns {Promise<Object>} a ``db`` for ``plexisum-file.js``
 */
export async function openDbFromBytes(bytes, sqlite3 = null) {
    if (!sqlite3) sqlite3 = await getSqlite3();
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const db = new sqlite3.oo1.DB(':memory:');
    const ptr = sqlite3.wasm.allocFromTypedArray(data);
    let rc;
    try {
        rc = sqlite3.capi.sqlite3_deserialize(
            db.pointer,
            'main',
            ptr,
            data.length,
            data.length,
            DESERIALIZE_FLAGS,
        );
    } catch (error) {
        sqlite3.wasm.dealloc(ptr);
        db.close();
        throw error;
    }
    if (rc !== sqlite3.capi.SQLITE_OK) {
        sqlite3.wasm.dealloc(ptr);
        db.close();
        throw new Error(`Failed to deserialize .plexisum database (rc=${rc})`);
    }
    // NOTE: with FREEONCLOSE set, SQLite owns ``ptr`` and frees it on close.
    return wrapDb(sqlite3, db);
}
