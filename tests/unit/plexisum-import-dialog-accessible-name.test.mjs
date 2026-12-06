// A11y regression: renderImportWizard() in io.js exposes role="dialog" and
// aria-modal="true" but named itself only with a detached aria-label while its
// visible <h2> title had no id. Sibling PlexiSum dialogs resolve their name
// from a visible heading through aria-labelledby. Link the visible heading via
// aria-labelledby (keeping aria-label as a safe fallback), mirroring the shared
// openModal() naming helper in ui/modal.js.
// Reads committed blobs, not the dirty working tree. Scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GIT_DIR = new URL('../../.git', import.meta.url).pathname;
function blob(path) {
  return execFileSync('git', ['--git-dir=' + GIT_DIR, 'show', 'HEAD:' + path], {
    encoding: 'utf8',
  });
}

const IO = blob('src/js/suite/apps/plexisum/workspace/io.js');
const PANELS = blob('src/js/suite/apps/plexisum/workspace/panels.js');

const start = IO.indexOf('export function renderImportWizard(');
assert.ok(start !== -1, 'wizard factory must exist');
const wizard = IO.slice(start, start + 1400);

test('import wizard is a modal dialog with a heading-backed name and a fallback', () => {
  assert.ok(wizard.includes("overlay.setAttribute('role', 'dialog');"),
    'dialog role retained');
  assert.ok(wizard.includes("overlay.setAttribute('aria-modal', 'true');"),
    'modal semantics retained');
  assert.ok(wizard.includes("overlay.setAttribute('aria-label', 'Map imported columns');"),
    'non-empty aria-label remains as a safe fallback');
  assert.ok(wizard.includes("overlay.setAttribute('aria-labelledby', title.id);"),
    'dialog is labelled by its visible heading');
});

test('the aria-labelledby target is the real visible h2, not a detached string', () => {
  assert.ok(wizard.includes("const title = document.createElement('h2');"),
    'the label target is an h2');
  assert.ok(wizard.includes("title.id = 'piw-import-title';"),
    'the visible heading carries a stable label id');
  assert.ok(wizard.includes("title.textContent = 'Map imported columns';"),
    'the heading has visible text');
  const idMatch = wizard.match(/title\.id = '([^']+)'/);
  assert.ok(idMatch && idMatch[1] === 'piw-import-title',
    `label id must resolve to the heading id, got ${JSON.stringify(idMatch?.[1])}`);
});

test('sibling PlexiSum dialogs resolve their names from visible headings too', () => {
  assert.ok(PANELS.includes("dialog.setAttribute('aria-labelledby', heading.id);"),
    'sibling dialog is labelled by its heading');
  assert.ok(PANELS.includes('heading.id = `plexisum-dialog-title-${++dialogTitleSeq}`;'),
    'sibling heading carries the label id');
  assert.ok(PANELS.includes("heading.textContent = title || '';"),
    'sibling label target has visible text');
});
