import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Export an in-memory `node:sqlite` DatabaseSync as raw SQLite bytes.
 *
 * `DatabaseSync.serialize()` is not available in the Node build used by CI, so
 * we use `VACUUM INTO` to materialise a standalone database file and read it
 * back. The resulting bytes are valid SQLite and can be re-opened via
 * `db.deserialize()` (which IS available).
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
