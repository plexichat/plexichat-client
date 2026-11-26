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
window.escapeHtml = (value) => String(value);

const { clampPrintScale, buildPrintDocument, installDataPanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-data.js');

test('print scale is clamped to a bounded whole percentage', () => {
  assert.equal(clampPrintScale('75'), 75);
  assert.equal(clampPrintScale(1), 10);
  assert.equal(clampPrintScale(999), 200);
  assert.equal(clampPrintScale('nope'), 100);
  assert.equal(clampPrintScale('88.6'), 89);
});

test('print document honours page setup, scaling and bounded pages', () => {
  const pages = [
    { rows: [['h1', 'h2'], ['a', 'b']] },
    { rows: [['h1', 'h2'], ['c', 'd']] },
  ];
  const html = buildPrintDocument({
    title: 'Report', pageSize: 'A4', orientation: 'landscape', marginMm: 12,
    scale: 50, header: 'Quarterly', pages,
    footerFor: (n) => `Page ${n} of 2`,
  });
  assert.match(html, /@page \{ size: A4 landscape; margin: 12mm; \}/);
  assert.match(html, /transform: scale\(0\.5\)/);
  assert.equal((html.match(/class="print-page"/g) || []).length, 2);
  assert.match(html, /Quarterly/);
  assert.match(html, /Page 1 of 2/);
  assert.match(html, /Page 2 of 2/);
  assert.match(html, /<td>a<\/td>/);
  assert.doesNotMatch(html, /<td>e<\/td>/, 'rows outside the bounded used range are absent');
});

test('print panel exposes scale and PDF export wired to the print pipeline', () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  let openedHtml = '';
  const originalOpen = window.open;
  window.open = () => ({
    document: {
      write: (html) => { openedHtml = html; },
      close: () => {},
    },
  });
  const api = {
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
    cellKey: (r, c) => `${r}:${c}`,
    usedRange: () => ({ minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 }),
    setStatus: () => {},
    renderTable(grid) {
      const table = document.createElement('table');
      for (const row of grid) {
        const tr = document.createElement('tr');
        for (const value of row) {
          const td = document.createElement('td');
          td.textContent = String(value);
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      return table;
    },
  };
  const cells = new Map([
    ['0:0', { value: 'h1', value_type: 'text' }],
    ['0:1', { value: 'h2', value_type: 'text' }],
    ['1:0', { value: 'a', value_type: 'text' }],
    ['1:1', { value: 'b', value_type: 'text' }],
  ]);
  installDataPanels({
    state: { title: 'Report', workbookId: '1', activeSheetId: 's1', cells, hiddenRows: new Set(), hiddenColumns: new Set() },
    api,
  });
  try {
    api.openPrintPanel();
    const panel = root.querySelector('[aria-label="Print layout"]');
    const scale = panel.querySelector('[aria-label="Scale"]');
    assert.ok(scale);
    scale.value = '60';
    scale.dispatchEvent(new window.Event('input', { bubbles: true }));
    const pdf = panel.querySelector('[aria-label="Export to PDF"]');
    assert.ok(pdf);
    pdf.click();
    assert.match(openedHtml, /@page/);
    assert.match(openedHtml, /transform: scale\(0\.6\)/);
    assert.match(openedHtml, /<td>a<\/td>/);
  } finally {
    window.open = originalOpen;
  }
});
