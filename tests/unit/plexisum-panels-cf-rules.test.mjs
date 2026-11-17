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
  summarizeConditionalRule,
  reorderRules,
  conditionalRuleMatches,
  buildConditionalPreview,
  installFormattingPanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

test('conditional rule summary and reorder helpers', () => {
  const rule = {
    id: 'r1', rule_type: 'cell_value',
    criteria: { operator: 'gt', value: 5 },
    row_start: 0, column_start: 0, row_end: 3, column_end: 2,
    style: { fill: { color: '#ffd7a7' } },
  };
  const summary = summarizeConditionalRule(rule);
  assert.match(summary, /cell value/);
  assert.match(summary, /gt 5/);
  assert.match(summary, /A1:B3/);
  assert.match(summary, /#ffd7a7/);

  const rules = [rule, { ...rule, id: 'r2' }, { ...rule, id: 'r3' }];
  assert.deepEqual(reorderRules(rules, 'r1', 1).map((r) => r.id), ['r2', 'r1', 'r3']);
  assert.deepEqual(reorderRules(rules, 'r3', 1).map((r) => r.id), ['r1', 'r2', 'r3'], 'last rule cannot move down');
  assert.notEqual(reorderRules(rules, 'r1', 1), rules, 'a new array is returned');
  assert.equal(conditionalRuleMatches({ rule_type: 'blank' }, ''), true);
  assert.equal(buildConditionalPreview([[1, 2]], { rule_type: 'cell_value', criteria: { operator: 'gt', value: 1 } }).matched, 1);
});

const RULES = [
  { id: 'a', rule_type: 'cell_value', criteria: { operator: 'gt', value: 5 }, row_start: 0, column_start: 0, row_end: 2, column_end: 2, style: { fill: { color: '#ffd7a7' } } },
  { id: 'b', rule_type: 'text_contains', criteria: { text: 'Banana' }, row_start: 0, column_start: 0, row_end: 2, column_end: 2, style: { fill: { color: '#a7ffd7' } } },
];

test('conditional formatting panel renders actionable rules and a live preview', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  let setStatus = '';
  const api = {
    cellKey: (r, c) => `${r}:${c}`,
    loadViewport: async () => {},
    setStatus: (text) => { setStatus = text; },
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
  };
  const state = {
    workbookId: '1', activeSheetId: 's1', canEdit: true,
    conditionalFormats: RULES.map((r) => ({ ...r })),
    cells: new Map([
      ['0:0', { value: 'Apple', value_type: 'text' }],
      ['0:1', { value: 10, value_type: 'number' }],
      ['1:0', { value: 'Banana', value_type: 'text' }],
      ['1:1', { value: 30, value_type: 'number' }],
    ]),
  };
  installFormattingPanels({ state, root, api });
  api.openFormatRulesPanel();
  await Promise.resolve();
  const panel = root.querySelector('[aria-label="Conditional formatting rules"]');
  assert.ok(panel);
  const rows = panel.querySelectorAll('.plexisum-format-rule-row');
  assert.equal(rows.length, 2);
  assert.ok(panel.querySelector('[aria-label="Move rule 1 up"]'));
  assert.ok(panel.querySelector('[aria-label="Move rule 1 down"]'));
  assert.ok(panel.querySelector('[aria-label="Edit rule 1"]'));
  assert.ok(panel.querySelector('[aria-label="Delete rule 1"]'));

  panel.querySelector('[aria-label="Move rule 1 down"]').click();
  await Promise.resolve();
  assert.deepEqual(state.conditionalFormats.map((r) => r.id), ['b', 'a']);
  assert.match(setStatus, /priority updated/);

  panel.querySelector('[aria-label="Edit rule 2"]').click();
  assert.equal(panel.querySelector('.cf-add').textContent, 'Update rule');
  assert.equal(panel.querySelector('.cf-cancel-edit').hidden, false);
  panel.querySelector('.cf-cancel-edit').click();
  assert.equal(panel.querySelector('.cf-add').textContent, 'Add rule');

  const preview = panel.querySelector('.plexisum-cf-preview');
  assert.ok(preview.querySelector('table'));
  panel.querySelector('.cf-rule-type').value = 'text_contains';
  panel.querySelector('.cf-rule-type').dispatchEvent(new window.Event('change', { bubbles: true }));
  panel.querySelector('.cf-text').value = 'apple';
  panel.querySelector('.cf-text').dispatchEvent(new window.Event('input', { bubbles: true }));
  // The preview coalesces `input` events on a timer; `change` is committed
  // immediately, so dispatch it too to observe the updated sample synchronously.
  panel.querySelector('.cf-text').dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(preview.querySelectorAll('td.is-cf-match').length, 1, 'live cell preview keeps working');
});
