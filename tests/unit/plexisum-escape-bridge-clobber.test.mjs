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

// Pin the exact attack the regression guards: the mutable escape bridge is
// replaced with an identity function (DOM clobbering / another script). Both
// sinks below must stay safe without consulting it.
window.escapeHtml = (value) => String(value);

const { buildPrintDocument, installDataPanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-data.js');

const XSS = '<img src=x onerror="window.__pwned=1">';

test('print document escapes shared-sheet content with a clobbered escape bridge', () => {
  const html = buildPrintDocument({
    title: XSS,
    header: `Q3 ${XSS}`,
    pages: [{ rows: [[XSS, 'Qty'], ['plain', '1']] }],
    footerFor: () => XSS,
  });

  // No raw payload survives in any of the four interpolated positions.
  assert.equal(html.includes(XSS), false);
  assert.doesNotMatch(html, /<img\b/i, 'no live element injected into the print document');
  assert.match(html, /&lt;img src=x onerror=&quot;window\.__pwned=1&quot;&gt;/);
  assert.match(html, /<td>plain<\/td>/, 'ordinary cell content is unaffected');
});

test('print page setup cannot break out of the generated stylesheet', () => {
  const html = buildPrintDocument({
    pageSize: 'A4} </style>' + XSS,
    orientation: 'landscape} body{background:url(javascript:alert(1))',
    marginMm: '12mm; } body { color: red',
    pages: [{ rows: [['value']] }],
  });

  assert.match(html, /@page \{ size: A4 portrait; margin: 0mm; \}/);
  assert.doesNotMatch(html, /<img\b/i);
  assert.doesNotMatch(html, /javascript:/i);
  assert.equal((html.match(/<\/style>/g) || []).length, 1, 'only the legitimate closing style tag remains');
});

test('sort/filter column headers are escaped with a clobbered escape bridge', () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
    readRangeData: () => ({ data: [[XSS, 'Qty'], ['a', 1]] }),
    renderTable: () => document.createElement('table'),
    usedRange: () => ({ minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 }),
    setStatus: () => {},
    loadViewport: async () => {},
  };
  installDataPanels({ state: { filters: [], cells: new Map() }, api });

  api.openSortFilterPanel();
  const panel = root.querySelector('[aria-label="Sort & filter"]');
  assert.ok(panel);
  const filterColumn = panel.querySelector('.sf-filter-column');
  const sortColumn = panel.querySelector('.sf-sort-column');
  for (const select of [filterColumn, sortColumn]) {
    assert.equal(select.querySelector('img'), null, 'no live element in the header options');
    const option = select.querySelector('option');
    assert.ok(option.textContent.includes(XSS), 'payload renders as literal option text');
    assert.doesNotMatch(option.innerHTML, /<img\b/i);
  }
});
