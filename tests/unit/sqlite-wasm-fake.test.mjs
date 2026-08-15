import test from 'node:test';
import assert from 'node:assert/strict';

import { openDbFromBytes, wrapDb } from '../../src/js/suite/apps/plexisum/sqlite-wasm.js';

/**
 * A fake ``@sqlite.org/sqlite-wasm`` runtime that records every call so the
 * adapter (``wrapDb`` / ``openDbFromBytes``) can be verified without loading
 * the real WASM binary.
 */
function makeFakeRuntime() {
    const calls = [];
    const stmts = [];
    const makeStmt = () => {
        const stmt = {
            // The oo1 bind() takes a single array argument.
            bind(...args) { calls.push(['bind', args[0]]); return stmt; },
            stepFinalize() { calls.push(['stepFinalize']); },
            finalize() { calls.push(['finalize']); },
        };
        stmts.push(stmt);
        return stmt;
    };
    const db = {
        pointer: 0xabcd,
        selectObjects(sql, bind) { calls.push(['selectObjects', sql, bind]); return [{ a: 1 }]; },
        selectObject(sql, bind) { calls.push(['selectObject', sql, bind]); return { a: 1 }; },
        prepare(sql) { calls.push(['prepare', sql]); return makeStmt(); },
        exec(sql) { calls.push(['exec', sql]); },
        changes() { return 7; },
        close() { calls.push(['close']); },
    };
    const sqlite3 = {
        // `new sqlite3.oo1.DB(':memory:')` must yield the fake db so
        // openDbFromBytes operates on the same object wrapDb tests do.
        oo1: { DB: class { constructor() { calls.push(['new DB']); return db; } } },
        capi: {
            SQLITE_OK: 0,
            sqlite3_last_insert_rowid(ptr) { calls.push(['last_insert_rowid', ptr]); return 42; },
            sqlite3_js_db_export(ptr, name) {
                calls.push(['db_export', ptr, name]);
                return new Uint8Array([1, 2, 3]);
            },
            sqlite3_deserialize(...args) { calls.push(['deserialize', ...args]); return 0; },
        },
        wasm: {
            allocFromTypedArray(data) { calls.push(['alloc', data.length]); return 99; },
            dealloc(ptr) { calls.push(['dealloc', ptr]); },
        },
    };
    return { sqlite3, db, calls, stmts };
}

test('wrapDb.all/get omit the bind argument for parameterless queries', () => {
    const { sqlite3, db, calls } = makeFakeRuntime();
    const wrapped = wrapDb(sqlite3, db);

    const rows = wrapped.all('SELECT * FROM t');
    assert.deepEqual(rows, [{ a: 1 }]);
    const row = wrapped.get('SELECT 1');
    assert.deepEqual(row, { a: 1 });

    assert.deepEqual(calls.find((c) => c[0] === 'selectObjects'), ['selectObjects', 'SELECT * FROM t', undefined]);
    assert.deepEqual(calls.find((c) => c[0] === 'selectObject'), ['selectObject', 'SELECT 1', undefined]);
});

test('wrapDb.all/get pass positional params as a single bind array', () => {
    const { sqlite3, db, calls } = makeFakeRuntime();
    const wrapped = wrapDb(sqlite3, db);

    wrapped.all('SELECT * FROM t WHERE x = ? AND y = ?', 1, 'two');
    wrapped.get('SELECT * FROM t WHERE id = ?', 5);

    assert.deepEqual(calls.find((c) => c[0] === 'selectObjects'), ['selectObjects', 'SELECT * FROM t WHERE x = ? AND y = ?', [1, 'two']]);
    assert.deepEqual(calls.find((c) => c[0] === 'selectObject'), ['selectObject', 'SELECT * FROM t WHERE id = ?', [5]]);
});

test('wrapDb.run does not bind a parameterless statement', () => {
    const { sqlite3, db, calls, stmts } = makeFakeRuntime();
    const wrapped = wrapDb(sqlite3, db);

    const result = wrapped.run('DELETE FROM t');
    assert.deepEqual(result, { changes: 7, lastInsertRowid: 42 });
    assert.equal(stmts.length, 1);
    assert.ok(!calls.some((c) => c[0] === 'bind'), 'no bind() call for a parameterless statement');
    assert.deepEqual(calls.map((c) => c[0]).filter((c) => c === 'prepare' || c === 'stepFinalize' || c === 'finalize').length >= 3, true);
});

test('wrapDb.run binds positional params', () => {
    const { sqlite3, db, calls } = makeFakeRuntime();
    const wrapped = wrapDb(sqlite3, db);

    wrapped.run('INSERT INTO t VALUES (?, ?)', 1, 'x');
    const bindCall = calls.find((c) => c[0] === 'bind');
    assert.deepEqual(bindCall, ['bind', [1, 'x']]);
});

test('wrapDb.exec, serialize, and close delegate to the underlying db', () => {
    const { sqlite3, db, calls } = makeFakeRuntime();
    const wrapped = wrapDb(sqlite3, db);

    wrapped.exec('CREATE TABLE t (id INTEGER)');
    const exported = wrapped.serialize();
    wrapped.close();

    assert.deepEqual(calls.find((c) => c[0] === 'exec'), ['exec', 'CREATE TABLE t (id INTEGER)']);
    assert.deepEqual(exported, new Uint8Array([1, 2, 3]));
    assert.ok(calls.some((c) => c[0] === 'close'));
});

test('openDbFromBytes deserializes bytes through the injected runtime', async () => {
    const { sqlite3, db, calls } = makeFakeRuntime();
    const wrapped = await openDbFromBytes(new Uint8Array([9, 9, 9]), sqlite3);

    assert.equal(wrapped.raw, db, 'returns the wrapped oo1 db');
    assert.ok(calls.some((c) => c[0] === 'new DB'));
    assert.deepEqual(
        calls.find((c) => c[0] === 'deserialize'),
        ['deserialize', 0xabcd, 'main', 99, 3, 3, 0x0001 | 0x0002],
    );
});

test('serialize() round-trips through the fake runtime', async () => {
    const { sqlite3, db, calls } = makeFakeRuntime();
    const wrapped = wrapDb(sqlite3, db);
    const exported = wrapped.serialize();
    assert.ok(exported instanceof Uint8Array, 'serialize returns the exported bytes');

    // Feeding those bytes back through openDbFromBytes must deserialize them
    // into a working wrapped db — the same path the local-file codec uses when
    // a saved .plexisum is re-opened.
    const reopened = await openDbFromBytes(exported, sqlite3);
    assert.equal(reopened.raw, db, 'round-trip yields a wrapped db over the same handle');
    assert.ok(calls.some((c) => c[0] === 'db_export'), 'serialize delegated to sqlite3_js_db_export');
    assert.ok(
        calls.some((c) => c[0] === 'deserialize'),
        're-open deserialized the exported bytes',
    );
});

test('openDbFromBytes cleans up and rejects on a failed deserialize', async () => {
    const { sqlite3, calls } = makeFakeRuntime();
    sqlite3.capi.sqlite3_deserialize = (...args) => {
        calls.push(['deserialize', ...args]);
        return 1; // non-OK
    };

    await assert.rejects(
        () => openDbFromBytes(new Uint8Array([1, 2]), sqlite3),
        /deserialize/i,
    );
    assert.ok(calls.some((c) => c[0] === 'dealloc'));
    assert.ok(calls.some((c) => c[0] === 'close'), 'db is closed on failure');
});
