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

const {
  evaluateValidation,
  installFormattingPanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

test('evaluateValidation checks whole numbers and bounds', () => {
  assert.equal(evaluateValidation('whole', { min: 1, max: 5 }, '3').valid, true);
  assert.equal(evaluateValidation('whole', { min: 1, max: 5 }, '7').valid, false);
  assert.equal(evaluateValidation('whole', {}, '2.5').valid, false);
  assert.equal(evaluateValidation('decimal', { min: 0 }, '2.5').valid, true);
  assert.equal(evaluateValidation('decimal', { min: 0 }, '-1').valid, false);
  assert.equal(evaluateValidation('decimal', {}, 'abc').valid, false);
});

test('evaluateValidation checks lists, lengths and dates', () => {
  assert.equal(evaluateValidation('list', { allowed: ['Yes', 'No'] }, 'yes').valid, true);
  assert.equal(evaluateValidation('list', { allowed: ['Yes', 'No'] }, 'maybe').valid, false);
  assert.equal(evaluateValidation('length', { min: 2, max: 4 }, 'abc').valid, true);
  assert.equal(evaluateValidation('length', { min: 2, max: 4 }, 'abcde').valid, false);
  const start = Date.parse('2024-01-01');
  const end = Date.parse('2024-12-31');
  assert.equal(evaluateValidation('date', { after: start, before: end }, '2024-06-01').valid, true);
  assert.equal(evaluateValidation('date', { after: start, before: end }, '2023-06-01').valid, false);
  assert.equal(evaluateValidation('date', {}, 'not a date').valid, false);
});

test('blank values are allowed by the builder', () => {
  assert.equal(evaluateValidation('whole', { min: 1 }, '').valid, true);
  assert.equal(evaluateValidation('list', { allowed: ['x'] }, '  ').valid, true);
});

test('validation rule builder previews the test value live', () => {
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
  assert.ok(panel);

  const result = panel.querySelector('.plexisum-val-result');
  const testInput = panel.querySelector('.plexisum-val-test input');
  assert.ok(result && testInput);

  // List rule
  panel.querySelector('.val-rule-type').value = 'list';
  panel.querySelector('.val-rule-type').dispatchEvent(new window.Event('change', { bubbles: true }));
  panel.querySelector('.val-list').value = 'Yes, No';
  testInput.value = 'yes';
  testInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(result.classList.contains('is-valid'), true);
  assert.match(result.textContent, /allowed list/);

  testInput.value = 'maybe';
  testInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(result.classList.contains('is-invalid'), true);

  // Whole-number rule reuses the same criteria builder used for saving.
  panel.querySelector('.val-rule-type').value = 'whole';
  panel.querySelector('.val-rule-type').dispatchEvent(new window.Event('change', { bubbles: true }));
  panel.querySelector('.val-min').value = '1';
  panel.querySelector('.val-max').value = '5';
  panel.querySelector('.val-operator').value = 'between';
  testInput.value = '3';
  testInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(result.classList.contains('is-valid'), true);
  testInput.value = '9';
  testInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(result.classList.contains('is-invalid'), true);
});
