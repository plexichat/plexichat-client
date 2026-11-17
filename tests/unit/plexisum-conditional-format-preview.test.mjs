import test, { mock } from 'node:test';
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
  conditionalRuleMatches,
  buildConditionalPreview,
  installFormattingPanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

test('conditionalRuleMatches covers every rule type', () => {
  const valueRule = (operator, target) => ({ rule_type: 'cell_value', criteria: { operator, value: target } });
  assert.equal(conditionalRuleMatches(valueRule('gt', 5), 7), true);
  assert.equal(conditionalRuleMatches(valueRule('gt', 5), 3), false);
  assert.equal(conditionalRuleMatches(valueRule('lte', 5), 5), true);
  assert.equal(conditionalRuleMatches(valueRule('eq', 5), 5), true);
  assert.equal(conditionalRuleMatches(valueRule('neq', 5), 5), false);
  assert.equal(conditionalRuleMatches(valueRule('gt', 5), 'n/a'), false);
  assert.equal(conditionalRuleMatches({ rule_type: 'blank' }, ''), true);
  assert.equal(conditionalRuleMatches({ rule_type: 'blank' }, 'x'), false);
  assert.equal(conditionalRuleMatches({ rule_type: 'text_contains', criteria: { text: 'ALI' } }, 'Alibaba'), true);
  const duplicates = new Map([['x', 2]]);
  assert.equal(conditionalRuleMatches({ rule_type: 'duplicate' }, 'x', duplicates), true);
  assert.equal(conditionalRuleMatches({ rule_type: 'duplicate' }, 'y', duplicates), false);
});

test('buildConditionalPreview flags matched cells and counts them', () => {
  const grid = [[1, 2], [3, 4]];
  const result = buildConditionalPreview(grid, {
    rule_type: 'cell_value', criteria: { operator: 'gt', value: 2 },
  });
  assert.equal(result.matched, 2);
  assert.deepEqual(result.cells[0].map((c) => c.matched), [false, false]);
  assert.deepEqual(result.cells[1].map((c) => c.matched), [true, true]);
  assert.deepEqual(grid, [[1, 2], [3, 4]], 'source grid is not mutated');
});

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    cellKey: (r, c) => `${r}:${c}`,
    loadViewport: async () => {},
    setStatus: () => {},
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
    conditionalFormats: [],
    cells: new Map([
      ['0:0', { value: 'Apple', value_type: 'text' }],
      ['0:1', { value: 10, value_type: 'number' }],
      ['1:0', { value: 'Banana', value_type: 'text' }],
      ['1:1', { value: 30, value_type: 'number' }],
    ]),
  };
  installFormattingPanels({ state, root, api });
  return { root, api, state };
}

test('conditional preview updates when criteria change', () => {
  const ctx = makeCtx();
  // Call the opener from the installed api (populated by installFormattingPanels).
  const api = ctx.api;
  assert.ok(typeof api.openFormatRulesPanel === 'function');
  api.openFormatRulesPanel();
  const panel = ctx.root.querySelector('[aria-label="Conditional formatting rules"]');
  assert.ok(panel, 'panel rendered');

  const preview = panel.querySelector('.plexisum-cf-preview');
  assert.ok(preview, 'live preview rendered');
  const table = preview.querySelector('table');
  assert.ok(table);
  assert.equal(table.querySelectorAll('tr').length, 2, 'two preview rows from the used range');

  // Switch to a text rule that matches "Apple".
  panel.querySelector('.cf-rule-type').value = 'text_contains';
  panel.querySelector('.cf-rule-type').dispatchEvent(new window.Event('change', { bubbles: true }));
  panel.querySelector('.cf-text').value = 'apple';
  panel.querySelector('.cf-text').dispatchEvent(new window.Event('input', { bubbles: true }));
  // The preview coalesces `input` events on a timer; `change` is committed
  // immediately, so dispatch it too to observe the updated sample synchronously.
  panel.querySelector('.cf-text').dispatchEvent(new window.Event('change', { bubbles: true }));
  const matched = preview.querySelectorAll('td.is-cf-match');
  assert.equal(matched.length, 1);
  assert.equal(matched[0].textContent, 'Apple');
  assert.ok(matched[0].style.backgroundColor, 'matched cell carries the chosen fill color');
});
