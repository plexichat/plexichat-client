// Accessibility regression (WCAG 4.1.2 / 4.1.3): the PlexiScript status-bar
// cursor/line/size counters were visual-only spans, rebuilt with a bare
// innerHTML write on every cursor move and edit, with no role, accessible name
// or live region. Scalar/attribute assertions only -- no happy-dom DOM
// deep-diff, no DOM library at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HELPER_URL = new URL('../../src/js/plexiscript/status-bar-count-aria.js', import.meta.url);
const EDITOR_URL = new URL('../../src/js/plexiscript.js', import.meta.url);
const {
  normalizeStatusCount,
  normalizeSizeKB,
  cursorPositionLabel,
  lineCountLabel,
  fileSizeLabel,
  syncStatusBarCounts,
} = await import(HELPER_URL);

function fakeNode() {
  return { innerHTML: '' };
}

test('status-bar scalars normalize untrusted values', () => {
  assert.equal(normalizeStatusCount(7), 7);
  assert.equal(normalizeStatusCount(0), 0);
  assert.equal(normalizeStatusCount('3'), 3);
  assert.equal(normalizeStatusCount('x'), 0);
  assert.equal(normalizeStatusCount(-4), 0);
  assert.equal(normalizeStatusCount(Infinity), 0);
  assert.equal(normalizeSizeKB('2.34'), '2.3');
  assert.equal(normalizeSizeKB('x'), '0.0');
});

test('accessible names mirror the painted counter text', () => {
  assert.equal(cursorPositionLabel(3, 12), 'Line 3, column 12');
  assert.equal(lineCountLabel(1), '1 line');
  assert.equal(lineCountLabel(4), '4 lines');
  assert.equal(lineCountLabel(0), '0 lines');
  assert.equal(fileSizeLabel('2.3'), '2.3 KB');
});

test('syncing the status bar installs named live counters', () => {
  const node = fakeNode();
  assert.equal(syncStatusBarCounts(node, {
    filename: 'main.js', language: 'javascript',
    line: 3, col: 12, lines: 4, sizeKB: '2.3',
  }), true);
  const html = node.innerHTML;
  assert.ok(html.includes('Ln 3, Col 12'));
  assert.ok(html.includes('4 lines'));
  assert.ok(html.includes('2.3 KB'));
  assert.ok(html.includes('role="status"'));
  assert.ok(html.includes('aria-live="polite"'));
  assert.ok(html.includes('aria-label="Line 3, column 12"'));
  assert.ok(html.includes('aria-label="4 lines"'));
  assert.ok(html.includes('aria-label="2.3 KB"'));
  assert.equal(syncStatusBarCounts(null, {}), false);
});

test('retained status bar is re-named on every update, not just at creation', () => {
  const node = fakeNode();
  syncStatusBarCounts(node, { filename: 'a.js', language: 'javascript', line: 1, col: 1, lines: 1, sizeKB: '0.0' });
  assert.ok(node.innerHTML.includes('aria-label="1 line"'));
  syncStatusBarCounts(node, { filename: 'a.js', language: 'javascript', line: 9, col: 4, lines: 12, sizeKB: '3.5' });
  assert.ok(node.innerHTML.includes('aria-label="12 lines"'));
  assert.ok(node.innerHTML.includes('aria-label="Line 9, column 4"'));
  assert.ok(node.innerHTML.includes('aria-label="3.5 KB"'));
  assert.ok(!node.innerHTML.includes('aria-label="1 line"'), 'stale name replaced');
});

test('every status-bar write path routes through the sync helper', () => {
  const editor = readFileSync(EDITOR_URL, 'utf8');
  assert.ok(
    editor.includes("import { syncStatusBarCounts } from './plexiscript/status-bar-count-aria.js';"),
    'editor imports the shared sync helper',
  );
  assert.ok(/syncStatusBarCounts\(statusEl, \{/.test(editor),
    'updateStatusBar paints through the helper');
  assert.ok(!/statusEl\.innerHTML\s*=/.test(editor), 'no bare status-bar paint left');
});
