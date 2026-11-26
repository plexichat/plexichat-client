/**
 * Regression: the PlexiSum data-validation form announced its inline error
 * (role=alert) on a rejected "Add rule" but never flagged the offending
 * control, linked the message to it, or moved focus there. This mirrors the
 * shared form-field-errors contract used by the other fixed forms.
 *
 * Scalar/attribute assertions only: no happy-dom deep diffs.
 */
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
globalThis.fetch = async () => ({
  status: 200, ok: true, headers: { get: () => null },
  json: async () => ({ items: [] }),
});

const { installFormattingPanels } = await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

function openPanel() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    cellKey: (r, c) => `${r}:${c}`,
    loadViewport: async () => {},
    setStatus: () => {},
  };
  const state = { workbookId: '1', activeSheetId: 's1', canEdit: true, validations: [], cells: new Map() };
  installFormattingPanels({ state, root, api });
  api.openValidationPanel();
  const panel = root.querySelector('[aria-label="Data validation rules"]');
  assert.ok(panel, 'data validation panel opened');
  return { root, panel };
}

function clickAdd(panel) {
  panel.querySelector('.val-add').dispatchEvent(new window.Event('click', { bubbles: true }));
}

test('rejected Add rule flags + links the offending range field and focuses it', () => {
  const { root, panel } = openPanel();
  const range = panel.querySelector('.val-range');
  const error = panel.querySelector('.plexisum-val-form-error');

  range.value = 'not-a-range';
  clickAdd(panel);

  assert.equal(range.getAttribute('aria-invalid'), 'true', 'offending control is flagged invalid');
  const describedBy = (range.getAttribute('aria-describedby') || '').split(/\s+/);
  assert.ok(describedBy.includes('plexisum-val-form-error'), 'inline error is linked via aria-describedby');
  assert.equal(error.getAttribute('role'), 'alert');
  assert.match(error.textContent, /valid range/);
  assert.equal(document.activeElement, range, 'focus moved to the failing control');
  root.remove();
});

test('correcting the field clears the aria-invalid flag and description link', () => {
  const { root, panel } = openPanel();
  const range = panel.querySelector('.val-range');
  const error = panel.querySelector('.plexisum-val-form-error');

  range.value = 'bad';
  clickAdd(panel);
  assert.equal(range.getAttribute('aria-invalid'), 'true');

  range.value = 'A1:C20';
  range.dispatchEvent(new window.Event('input', { bubbles: true }));

  assert.equal(range.getAttribute('aria-invalid'), null, 'aria-invalid removed on correction');
  assert.equal(
    (range.getAttribute('aria-describedby') || '').includes('plexisum-val-form-error'),
    false,
    'aria-describedby link removed on correction',
  );
  assert.equal(error.textContent, '');
  root.remove();
});
