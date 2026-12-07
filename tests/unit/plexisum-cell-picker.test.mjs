import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
window.showToast = () => {};

const { installPanels } = await import('../../src/js/suite/apps/plexisum/workspace/panels.js');

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {};
  const state = { canEdit: true, selectedRow: 0, selectedColumn: 0, cells: new Map() };
  installPanels({ root, api, state });
  return { root, api, state };
}

function key(el, name, init = {}) {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
}

test('clicking a grid cell then confirming returns its A1 address', async () => {
  const { api } = makeCtx();
  const promise = api.showCellPicker({ columns: 4, rows: 3, value: 'A1' });
  const dialog = document.querySelector('.plexisum-dialog-cellpicker');
  assert.ok(dialog, 'dialog rendered');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.ok(dialog.getAttribute('aria-label'));

  const cells = dialog.querySelectorAll('.plexisum-cellpicker-cell');
  assert.equal(cells.length, 12, '4 columns x 3 rows of pickable cells');

  dialog.querySelector('[data-address="1:1"]').click(); // B2
  assert.equal(dialog.querySelector('.plexisum-cellpicker-address').value, 'B2');

  dialog.querySelector('.plexisum-dialog-actions .btn-primary').click();
  assert.equal(await promise, 'B2');
  assert.equal(document.querySelector('.plexisum-dialog-cellpicker'), null, 'dialog removed');
});

test('typing an address in the field and pressing Enter confirms it', async () => {
  const { api } = makeCtx();
  const promise = api.showCellPicker({ columns: 3, rows: 2, value: 'A1' });
  const dialog = document.querySelector('.plexisum-dialog-cellpicker');
  const field = dialog.querySelector('.plexisum-cellpicker-address');
  field.value = 'C7';
  key(field, 'Enter');
  assert.equal(await promise, 'C7');
});

test('cancel and Escape resolve to null and remove the dialog', async () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();

  const { api } = makeCtx();
  const cancelled = api.showCellPicker({ columns: 2, rows: 2 });
  document.querySelector('.plexisum-dialog-cellpicker .plexisum-dialog-actions .btn-secondary').click();
  assert.equal(await cancelled, null);

  const escaped = api.showCellPicker({ columns: 2, rows: 2 });
  const dialog = document.querySelector('.plexisum-dialog-cellpicker');
  key(dialog, 'Escape');
  assert.equal(await escaped, null);
  assert.equal(document.querySelector('.plexisum-dialog-cellpicker'), null);
});

test('Tab and Shift+Tab stay inside the dialog', async () => {
  const { api } = makeCtx();
  const promise = api.showCellPicker({ columns: 2, rows: 2 });
  const dialog = document.querySelector('.plexisum-dialog-cellpicker');
  const focusables = Array.from(dialog.querySelectorAll('button, input'));
  const last = focusables[focusables.length - 1];
  last.focus();
  key(last, 'Tab');
  assert.ok(document.activeElement === focusables[0], 'Tab wraps to first control');
  key(focusables[0], 'Tab', { shiftKey: true });
  assert.ok(document.activeElement === last, 'Shift+Tab wraps to last control');
  dialog.querySelector('.plexisum-dialog-actions .btn-secondary').click();
  await promise;
});

test('data-table insert no longer uses window.prompt for the top-left cell', () => {
  const source = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /window\.prompt\([^\n]*Top-left/);
  assert.match(source, /api\.showCellPicker\(\{/);
});

test('cell-picker grid cells expose gridcell role and aria-selected state', async () => {
  const { api } = makeCtx();
  const promise = api.showCellPicker({ columns: 3, rows: 2, value: 'A1' });
  const dialog = document.querySelector('.plexisum-dialog-cellpicker');
  const grid = dialog.querySelector('.plexisum-cellpicker-grid');
  assert.equal(grid.getAttribute('role'), 'grid', 'container still declares role="grid"');
  const cells = Array.from(dialog.querySelectorAll('.plexisum-cellpicker-cell'));
  assert.equal(cells.length, 6);
  assert.ok(cells.every((cell) => cell.getAttribute('role') === 'gridcell'),
    'every cell must declare role="gridcell"');
  assert.ok(cells.every((cell) => ['true', 'false'].includes(cell.getAttribute('aria-selected'))),
    'every cell must expose aria-selected as true or false');
  dialog.querySelector('[data-address="1:1"]').click(); // B2
  assert.equal(dialog.querySelector('[data-address="1:1"]').getAttribute('aria-selected'), 'true');
  assert.equal(dialog.querySelector('[data-address="0:0"]').getAttribute('aria-selected'), 'false');
  dialog.querySelector('.plexisum-dialog-actions .btn-secondary').click();
  await promise;
});
