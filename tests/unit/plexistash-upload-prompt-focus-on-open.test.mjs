// A11Y regression: the "Upload to PlexiStash?" confirmation dialog is opened
// from the launcher's local-file flow and appended to document.body, far from
// the trigger in DOM order. Leaving focus on the trigger stranded keyboard
// users with no way to reach the choices or dismiss the dialog without a long
// Tab tour back through the launcher. The dialog now moves focus to its first
// choice on open.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/suite/launcher/local-files.js', import.meta.url),
  'utf8',
);

test('upload-to-Stash confirmation dialog is body-appended and click-opened', () => {
  assert.ok(SRC.includes('export function askUploadToStash('), 'dialog entry point present');
  assert.ok(SRC.includes("setAttribute('role', 'dialog')"), 'dialog semantics present');
  assert.ok(SRC.includes('document.body.appendChild(overlay);'), 'dialog appended to body');
});

test('upload-to-Stash confirmation dialog moves focus into the dialog on open', () => {
  const mountAt = SRC.indexOf('overlay.appendChild(dialog);');
  assert.ok(mountAt !== -1, 'dialog mount site present');
  const mountBlock = SRC.slice(mountAt, mountAt + 900);
  assert.ok(
    /dialog\.querySelector\('\[data-choice="open"\]'\)\?\.focus\?\.\(\);/.test(mountBlock),
    'focus lands on the first choice when the dialog opens',
  );
});
