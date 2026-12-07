// Accessibility regression (WCAG 1.3.1): the PlexiSum conditional-format
// preview is a header-free data <table> -- no <th> cells to scope -- and had
// no <caption>, so assistive tech had no table association. Sibling PlexiSum
// tables declare header semantics; this grid gets a visually hidden caption
// instead, leaving the rendered grid byte-identical. Scalar/attribute asserts
// over a plain stub document only (no happy-dom, no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const { buildConditionalFormatPreviewTable } = await import(
  '../../src/js/suite/apps/plexisum/workspace/panels-formatting.js'
);

function stubDoc() {
  return {
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        children: [],
        attributes: {},
        style: {},
        classList: {
          values: [],
          add(value) { this.values.push(value); },
        },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        getAttribute(name) { return this.attributes[name] ?? null; },
        appendChild(child) { this.children.push(child); return child; },
      };
    },
  };
}

const cells = [
  [{ value: 'Region', matched: false }, { value: 5, matched: false }],
  [{ value: 'East', matched: true }, { value: 12, matched: false }],
];

test('conditional-format preview table declares a visually hidden caption', () => {
  const table = buildConditionalFormatPreviewTable(cells, '#ffffff', stubDoc());
  assert.equal(table.tagName, 'TABLE');
  const caption = table.children.find((node) => node.tagName === 'CAPTION');
  assert.ok(caption, 'preview table must render a <caption>');
  assert.equal(caption.textContent, 'Conditional formatting preview');
  assert.equal(caption.className, 'plexisum-sr-only', 'caption stays visually hidden');
  assert.equal(
    table.getAttribute('aria-label'), 'Conditional formatting preview',
    'existing accessible name is preserved',
  );
  assert.match(table.className, /plexisum-data-table/);
});

test('caption addition leaves the header-free data grid structure intact', () => {
  const table = buildConditionalFormatPreviewTable(cells, '#ffffff', stubDoc());
  const rows = table.children.filter((node) => node.tagName === 'TR');
  assert.equal(rows.length, 2, 'caption adds no header row');
  assert.equal(rows[0].children.length, 2);
  assert.equal(rows[0].children[0].textContent, 'Region');
  assert.ok(
    rows.every((row) => row.children.every((cell) => cell.tagName === 'TD')),
    'data cells stay plain td elements',
  );
  assert.equal(rows[1].children[0].classList.values.includes('is-cf-match'), true);
  assert.equal(rows[1].children[0].style.backgroundColor, '#ffffff');
  assert.equal(
    table.children.reduce((n, node) => n + (node.tagName === 'TH' ? 1 : 0), 0), 0,
    'the grid remains header-free by design',
  );
});
