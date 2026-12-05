import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
window.showToast = () => {};
let copied = null;
// share-copy.js statically imports the shared copyToClipboard helper, so stub
// its clipboard backend (the pattern used by both share-copy feedback suites)
// instead of a window bridge the copy button never calls.
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    clipboard: {
      writeText: async (value) => { copied = String(value); },
    },
  },
});
globalThis.navigator.clipboard = { writeText: async (value) => { copied = value; } };
globalThis.fetch = async () => ({
  status: 200,
  ok: true,
  headers: { get: () => null },
  json: async () => ({ items: [] }),
});

const { trapFocus } = await import('../../src/js/suite/apps/plexisum/workspace/panels.js');
const {
  PERMISSION_ACTIONS,
  permissionMatrixModel,
  installSharingPanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js');

test('permissionMatrixModel derives cells from grants, ranges and link permissions', () => {
  assert.deepEqual(PERMISSION_ACTIONS, ['view', 'edit', 'comment', 'share', 'protect']);
  const model = permissionMatrixModel(
    [
      { subject_id: '5', permissions: ['view', 'edit'], revoked_at: null },
      { subject_id: '9', permissions: ['view'], revoked_at: '2024-01-01' },
    ],
    [{ id: 'r1' }],
    ['view'],
  );
  assert.deepEqual(model.rows.map((r) => r.id), ['5', 'link', 'ranges']);
  const user = model.rows[0];
  assert.equal(user.cells.find((c) => c.action === 'edit').allowed, true);
  assert.equal(user.cells.find((c) => c.action === 'protect').allowed, false);
  assert.match(user.cells[0].label, /User 5: view allowed/);
  assert.equal(model.rows[1].cells.find((c) => c.action === 'view').allowed, true);
  assert.equal(model.rows[2].cells.find((c) => c.action === 'protect').allowed, true);
});

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    trapFocus,
    setStatus: () => {},
    showConfirm: async () => true,
  };
  const state = {
    workbookId: '42', activeSheetId: 's1', canEdit: true,
    grants: [{ subject_id: '5', permissions: ['view', 'edit'], revoked_at: null }],
    ranges: [{ id: 'r1' }],
  };
  installSharingPanels({ state, root, api });
  return { root, api, state };
}

function key(el, name, init = {}) {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
}

test('permission matrix dialog is accessible, focus-trapped and supports link sharing', async () => {
  const { root, api } = makeCtx();
  api.openPermissionMatrixPanel();
  const dialog = root.querySelector('.plexisum-permission-dialog');
  assert.ok(dialog);
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.ok(dialog.getAttribute('aria-label'));

  const table = dialog.querySelector('.plexisum-permission-table');
  assert.ok(table);
  assert.equal(table.querySelectorAll('thead th[scope="col"]').length, 6);
  assert.equal(table.querySelectorAll('tbody th[scope="row"]').length, 3);
  const boxes = table.querySelectorAll('tbody input[type="checkbox"]');
  assert.equal(boxes.length, 15, 'one checkbox per permission cell (3 rows x 5 actions)');
  assert.ok(Array.from(boxes).every((box) => box.disabled && box.getAttribute('aria-label')));

  const focusables = Array.from(dialog.querySelectorAll('button, input, select'));
  const last = focusables[focusables.length - 1];
  last.focus();
  key(last, 'Tab');
  assert.ok(document.activeElement === focusables[0]);

  dialog.querySelector('[aria-label="Link permission"]').value = 'edit';
  dialog.querySelector('[aria-label="Link expiry in days"]').value = '3';
  dialog.querySelector('.btn-primary').click();
  const link = dialog.querySelector('[aria-label="Shareable link"]');
  assert.ok(link, 'share link field rendered');
  assert.match(link.value, /\/suite\/sum\/share\/42\?p=edit&e=3/);
  assert.equal(dialog.querySelectorAll('tbody th[scope="row"]').length, 3);

  dialog.querySelector('.plexisum-link-action').click();
  assert.equal(copied, link.value, 'Copy link uses the clipboard bridge');

  key(dialog, 'Escape');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(root.querySelector('.plexisum-permission-dialog'), null);
});

test('share panel exposes the permission matrix entry point', async () => {
  const { root, api } = makeCtx();
  await api.openSharePanel();
  const panel = Array.from(root.querySelectorAll('[role="dialog"]')).find((p) => {
    const labelId = p.getAttribute('aria-labelledby');
    return labelId && p.querySelector(`#${labelId}`)?.textContent.trim() === 'Share workbook';
  });
  assert.ok(panel, 'the share dialog is named by its visible heading');
  assert.ok(panel.querySelector('.plexisum-open-matrix'), 'matrix button rendered in share panel');
});
