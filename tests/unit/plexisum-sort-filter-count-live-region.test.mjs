/**
 * UX-ZA126 regression: the PlexiSum "Sort & filter" panel rewrites the
 * "N of M rows shown" live-preview result count with textContent on every
 * filter/sort edit. That hint shipped as a plain <p class="plexisum-panel-hint">
 * with no role, no aria-live and no change guard, so screen-reader users were
 * never told how many rows survived a filter, and an identical repaint could
 * churn the node. The one persistent node now carries polite status semantics
 * and the write is guarded against identical text.
 * Scalar / attribute-only assertions on raw source bytes; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}

function summarySetup() {
  const code = source();
  const marker = "    const summary = document.createElement('p');";
  const endMarker = '    body.appendChild(summary);';
  const start = code.indexOf(marker);
  assert.ok(start >= 0, 'sort/filter preview summary node must be present');
  const end = code.indexOf(endMarker, start);
  assert.ok(end > start, 'summary must be mounted into the panel body');
  return code.slice(start, end + endMarker.length);
}

test('sort/filter preview result count is a persistent polite status region', () => {
  const setup = summarySetup();
  assert.match(setup, /summary\.setAttribute\('role', 'status'\)/);
  assert.match(setup, /summary\.setAttribute\('aria-live', 'polite'\)/);
  assert.match(setup, /summary\.setAttribute\('aria-atomic', 'true'\)/);
  assert.doesNotMatch(setup, /aria-live['"],\s*['"]off/);
});

test('exactly one role and one aria-live are configured for the preview summary', () => {
  const setup = summarySetup();
  assert.equal((setup.match(/setAttribute\('role',\s*'status'\)/g) || []).length, 1);
  assert.equal((setup.match(/setAttribute\('aria-live',\s*'polite'\)/g) || []).length, 1);
});

test('the dynamic row count is written into the announced node with a stale guard', () => {
  const code = source();
  assert.ok(code.includes('buildSortFilterPreview(source, builder)'), 'count is derived from the live preview');
  assert.ok(
    code.includes('const summaryText = `${result.rows.length} of ${result.total} rows shown'),
    'count copy is prepared from the preview result',
  );
  assert.ok(
    code.includes('if (summary.textContent !== summaryText) summary.textContent = summaryText;'),
    'identical repaints do not re-announce stale text',
  );
  assert.doesNotMatch(code, /summary\.textContent\s*=\s*`\$\{result\.rows\.length\}/, 'no unguarded direct write remains');
});
