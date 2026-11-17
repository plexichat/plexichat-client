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

const {
  parseEnumValues,
  validationFormIssues,
  evaluateValidation,
  installFormattingPanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

test('enum parser accepts lines and commas, deduplicates case-insensitively', () => {
  assert.deepEqual(parseEnumValues('Yes\nNo\nyes, Maybe'), ['Yes', 'No', 'Maybe']);
  assert.deepEqual(parseEnumValues('  \n '), []);
});

test('form issues cover range bounds, enum size and inverted numeric bounds', () => {
  assert.deepEqual(validationFormIssues({
    type: 'list', criteria: { allowed: ['Yes', 'No'] }, rangeText: 'A1:C20',
  }), []);
  const issues = validationFormIssues({
    type: 'list', criteria: { allowed: ['Only'] }, rangeText: 'not-a-range',
  });
  assert.equal(issues.length, 2);
  assert.match(issues.join(' '), /valid range/);
  assert.match(issues.join(' '), /at least two/);
  assert.match(validationFormIssues({
    type: 'whole', criteria: { min: 10, max: 2 }, rangeText: 'A1:B4',
  })[0], /minimum must not exceed/);
});

test('enum values drive the live test-value feedback and inline errors', () => {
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

  panel.querySelector('.val-rule-type').value = 'list';
  panel.querySelector('.val-rule-type').dispatchEvent(new window.Event('change', { bubbles: true }));
  const enumInput = panel.querySelector('.val-enum');
  assert.ok(enumInput, 'dropdown/enum constraint textarea is present');
  enumInput.value = 'Yes\nNo\nMaybe';
  enumInput.dispatchEvent(new window.Event('input', { bubbles: true }));

  const result = panel.querySelector('.plexisum-val-result');
  const testInput = panel.querySelector('.plexisum-val-test input');
  testInput.value = 'maybe';
  testInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(result.classList.contains('is-valid'), true);
  assert.equal(testInput.getAttribute('aria-invalid'), 'false');

  testInput.value = 'Unknown';
  testInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(result.classList.contains('is-invalid'), true);
  assert.equal(testInput.getAttribute('aria-invalid'), 'true');

  const error = panel.querySelector('.plexisum-val-form-error');
  enumInput.value = 'Only';
  enumInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(error.textContent, /at least two/);
  assert.equal(error.classList.contains('has-issues'), true);

  enumInput.value = 'Yes\nNo';
  enumInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(error.textContent, '');
  assert.equal(error.classList.contains('has-issues'), false);
  assert.equal(evaluateValidation('list', { allowed: parseEnumValues(enumInput.value) }, 'no').valid, true);
});
