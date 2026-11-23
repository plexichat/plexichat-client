import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// User-facing copy actions must go through the shared `copyToClipboard`
// helper: it awaits the write and reports the real outcome. A raw
// `navigator.clipboard.writeText(...)` resolves to a rejected promise on a
// non-secure origin without any UI feedback, so call sites that fire it and
// then toast success lie to the user.
//
// `plexiscribe/toolbar.js` is out of scope: it reads the clipboard for paste
// (`readText`), it does not copy.
//
// `ui/clipboard.js` is the helper itself and necessarily calls `writeText`.
const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));

const ROUTED_FILES = [
  'app/listeners-composer.js',
  'members.js',
  'settings/applications/index.js',
  'settings/profile/status.js',
  'modules/settings/settings-profile.js',
  'modules/servers/parts/server-settings-data.js',
  'artifact-editor.js',
  'suite/apps/plexisum/local-viewer.js',
  'suite/apps/plexisum/workspace/panels-sharing.js',
];

test('user-facing copy actions route through copyToClipboard', () => {
  for (const rel of ROUTED_FILES) {
    const src = fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    assert.doesNotMatch(
      src,
      /navigator\.clipboard\.writeText\s*\(/,
      `${rel} still writes to the clipboard directly`,
    );
  }
});
