import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Export an in-memory `node:sqlite` DatabaseSync as raw SQLite bytes.
 *
 * `DatabaseSync.serialize()` is not available in the Node build used by CI, so
 * we use `VACUUM INTO` to materialise a standalone database file and read it
 * back. The resulting bytes are valid SQLite and can be re-opened via
 * `deserializeDb()` below (which avoids `db.deserialize()`, also missing in CI).
 */
export function serializeDb(db) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plexi-seed-'));
  const file = path.join(dir, 'db.sqlite').replace(/\\/g, '/');
  try {
    db.exec(`VACUUM INTO '${file}'`);
    return fs.readFileSync(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Re-open raw SQLite `bytes` as a `node:sqlite` DatabaseSync.
 *
 * `DatabaseSync.deserialize()` is also unavailable in the Node build used by CI,
 * so instead of feeding bytes into an in-memory db we write them to a temp file
 * and open that file directly. The bytes produced by `serializeDb` (a clean
 * `VACUUM INTO` database) are a valid standalone SQLite file.
 */
export function deserializeDb(bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plexi-open-'));
  const file = path.join(dir, 'db.sqlite').replace(/\\/g, '/');
  fs.writeFileSync(file, bytes);
  return new DatabaseSync(file);
}
