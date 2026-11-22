// Download filenames are attacker-influenced (shared workbook titles, imported
// stash titles, ...). Every save path must funnel the name through the shared
// sanitizer before handing it to the browser's `a.download`; downloadBlob used
// to assign the raw value while its siblings sanitized it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { downloadBlob, saveToDisk } from '../../src/js/plexiscript/file-handlers.js';

let lastAnchor = null;
globalThis.document = {
  body: {
    appendChild() {},
    removeChild() {},
  },
  createElement(tag) {
    assert.equal(tag, 'a');
    lastAnchor = { href: '', download: '', style: {}, click() {} };
    return lastAnchor;
  },
};
globalThis.URL.createObjectURL = () => 'blob:test';
globalThis.URL.revokeObjectURL = () => {};

test('downloadBlob strips directory components and traversal segments', () => {
  assert.equal(downloadBlob('x', '../../etc/passwd'), true);
  assert.equal(lastAnchor.download, 'passwd');

  assert.equal(downloadBlob('x', '..\\..\\windows\\system32\\evil.txt'), true);
  assert.equal(lastAnchor.download, 'evil.txt');

  assert.equal(downloadBlob('x', '~/.ssh/id_rsa'), true);
  assert.equal(lastAnchor.download, 'id_rsa');
});

test('downloadBlob neutralizes reserved characters, NUL bytes and over-long names', () => {
  downloadBlob('x', 'repo<report>?.txt');
  assert.equal(lastAnchor.download, 'repo_report__.txt');

  downloadBlob('x', 'a\u0000b.txt');
  assert.equal(lastAnchor.download, 'ab.txt');

  downloadBlob('x', 'x'.repeat(400));
  assert.ok(lastAnchor.download.length <= 255);

  // Empty input keeps the function's own default, itself a safe basename.
  downloadBlob('x', '');
  assert.equal(lastAnchor.download, 'download.txt');
});

test('saveToDisk uses the same hardened sanitizer as downloadBlob', () => {
  assert.equal(saveToDisk('../../secrets/report.txt', 'x'), true);
  assert.equal(lastAnchor.download, 'report.txt');
});
