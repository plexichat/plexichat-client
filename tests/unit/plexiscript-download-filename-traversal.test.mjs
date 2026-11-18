// The editor's Download action builds `a.download` from state.filename, which
// originates from the artifact title (attacker-controlled on shared artifacts).
// It used to assign the raw value, leaving `../../etc/passwd`-style traversal
// segments, reserved characters and over-long names in the suggested filename.
// Every other save path funnels through the shared sanitizer; this one must too.
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSafeDownloadFilename, createFindReplace } from '../../src/js/plexiscript/findreplace.js';

test('buildSafeDownloadFilename strips directory and traversal segments', () => {
  assert.equal(buildSafeDownloadFilename('../../etc/passwd', 'py'), 'passwd.py');
  assert.equal(buildSafeDownloadFilename('..\\..\\windows\\system32\\evil', 'js'), 'evil.js');
  assert.equal(buildSafeDownloadFilename('~/.ssh/id_rsa', 'txt'), 'id_rsa.txt');
  assert.equal(buildSafeDownloadFilename('/absolute/path/report', 'md'), 'report.md');
});

test('buildSafeDownloadFilename neutralizes reserved characters, NUL bytes and over-long names', () => {
  assert.equal(buildSafeDownloadFilename('repo<report>?.txt', 'txt'), 'repo_report__.txt');
  assert.equal(buildSafeDownloadFilename('a\u0000b', 'js'), 'ab.js');
  const long = buildSafeDownloadFilename('x'.repeat(400), 'txt');
  assert.ok(long.length <= 255 + 4, 'base name is capped by the shared sanitizer');
});

test('traversal-only and empty names fall back to a safe basename', () => {
  assert.equal(buildSafeDownloadFilename('..', 'js'), 'untitled.js');
  assert.equal(buildSafeDownloadFilename('', 'py'), 'untitled.py');
  assert.equal(buildSafeDownloadFilename(null, 'txt'), 'untitled.txt');
});

test('the extension is restricted to alphanumerics', () => {
  assert.equal(buildSafeDownloadFilename('notes', 'c++'), 'notes.c');
  assert.equal(buildSafeDownloadFilename('notes', '../evil"onload'), 'notes.evilonload');
});

test('createFindReplace().downloadFile uses the sanitized filename for a.download', () => {
  let lastAnchor = null;
  const savedDocument = globalThis.document;
  const savedCreate = globalThis.URL.createObjectURL;
  const savedRevoke = globalThis.URL.revokeObjectURL;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'a');
      lastAnchor = { href: '', download: '', click() {} };
      return lastAnchor;
    },
  };
  globalThis.URL.createObjectURL = () => 'blob:test';
  globalThis.URL.revokeObjectURL = () => {};
  try {
    const fr = createFindReplace({
      MODAL_ID: 'test-modal',
      state: { editor: {}, filename: '../../etc/passwd', language: 'python' },
    });
    fr.downloadFile();
    assert.equal(lastAnchor.download, 'passwd.py');
  } finally {
    globalThis.document = savedDocument;
    globalThis.URL.createObjectURL = savedCreate;
    globalThis.URL.revokeObjectURL = savedRevoke;
  }
});
