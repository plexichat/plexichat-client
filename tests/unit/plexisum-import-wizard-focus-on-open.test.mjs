// A11Y regression: the CSV/XLSX import-mapping wizard is opened by clicking
// the toolbar "Import CSV" / "Import XLSX" controls (via a file selection) and
// is appended to document.body, far from the toolbar trigger in tab order.
// It is a role="dialog" aria-modal="true" overlay, but focus used to stay on
// the toolbar button, so keyboard users could neither reach its column mapping
// controls nor dismiss it without a long Tab tour back through the toolbar.
// The wizard now moves focus to its first control (the header checkbox) when
// it opens. Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/io.js', import.meta.url),
  'utf8',
);

test('import-mapping wizard is a body-appended modal dialog', () => {
  assert.ok(SRC.includes('export function renderImportWizard('), 'wizard factory present');
  assert.ok(SRC.includes("overlay.setAttribute('role', 'dialog');"), 'dialog semantics present');
  assert.ok(SRC.includes("overlay.setAttribute('aria-modal', 'true');"), 'modal semantics present');
  assert.ok(SRC.includes('document.body.appendChild(wizard);'), 'wizard appended to body');
});

test('click-opened import-mapping wizard moves focus into the dialog on open', () => {
  const mountAt = SRC.indexOf('document.body.appendChild(wizard);');
  assert.ok(mountAt !== -1, 'wizard mount site present');
  const mountBlock = SRC.slice(mountAt, mountAt + 500);
  assert.ok(
    /wizard\.querySelector\('\.piw-header-checkbox'\)\?\.focus\?\.\(\);/.test(mountBlock),
    'focus lands on the first wizard control when it opens',
  );
});
