/**
 * Regression: the PlexiSum data-validation builder flags its "Test value"
 * input aria-invalid when a candidate fails the rule, but the visible reason
 * lives in a sibling .plexisum-val-result status region with no
 * aria-describedby link. A screen reader hears "invalid" without the reason.
 * Give the result an id, describe the input with it while invalid, and drop
 * the link as soon as the value is valid.
 *
 * Scalar/attribute assertions only; no happy-dom DOM deep diffs.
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
  status: 200,
  ok: true,
  headers: { get: () => null },
  json: async () => ({ items: [] }),
});

const { installFormattingPanels } = await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

function describedByTokens(input) {
  return (input.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter(Boolean);
}

function openPanel() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    cellKey: (r, c) => `${r}:${c}`,
    loadViewport: async () => {},
    setStatus: () => {},
  };
  const state = {
    workbookId: '1',
    activeSheetId: 's1',
    canEdit: true,
    validations: [],
    cells: new Map(),
  };
  installFormattingPanels({ state, root, api });
  api.openValidationPanel();
  const panel = root.querySelector('[aria-label="Data validation rules"]');
  assert.ok(panel, 'data validation panel opened');
  return { root, panel };
}

test('a rejected Test value is described by its visible validation reason', () => {
  const { root, panel } = openPanel();
  const input = panel.querySelector('.plexisum-val-preview input');
  const result = panel.querySelector('.plexisum-val-result');
  assert.ok(input, 'test value input exists');
  assert.ok(result, 'validation result region exists');

  panel.querySelector('.val-min').value = '2';
  input.value = 'abc';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));

  assert.equal(input.getAttribute('aria-invalid'), 'true', 'the failing value is flagged invalid');
  assert.match(result.textContent, /Enter a number/, 'visible reason names the failure');
  assert.ok(result.id, 'the result region has an id to reference');
  assert.ok(describedByTokens(input).includes(result.id), 'the reason is linked via aria-describedby');
  root.remove();
});

test('a valid Test value clears the stale description link', () => {
  const { root, panel } = openPanel();
  const input = panel.querySelector('.plexisum-val-preview input');
  const result = panel.querySelector('.plexisum-val-result');

  panel.querySelector('.val-min').value = '2';
  input.value = 'abc';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.ok(result.id, 'the result region has an id to reference');
  assert.ok(describedByTokens(input).includes(result.id), 'the failing reason is linked');

  input.value = '5';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));

  assert.equal(input.getAttribute('aria-invalid'), 'false', 'a passing value is no longer invalid');
  assert.equal(
    describedByTokens(input).includes(result.id),
    false,
    'the failure reason is no longer part of the input description',
  );
  root.remove();
});
