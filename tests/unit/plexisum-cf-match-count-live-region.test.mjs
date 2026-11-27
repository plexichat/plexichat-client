/**
 * UX-ZA118 regression: the PlexiSum Conditional Format panel rewrites the
 * "N matching cells in the preview range" hint with textContent on every
 * rule/range edit. That hint shipped as a plain <p class="plexisum-panel-hint">
 * with no role, no aria-live and no change guard, so screen-reader users were
 * never told how many cells a rule matched, and an identical repaint could
 * churn the node. The one persistent node now carries polite status semantics
 * and the write is guarded against identical text. Scalar / attribute-only
 * assertions on raw source bytes; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}

function hintSetup() {
  const code = source();
  const marker = "const previewHeading = document.createElement('p');";
  const endMarker = 'body.appendChild(previewHeading);';
  const start = code.indexOf(marker);
  assert.ok(start >= 0, 'conditional-format preview hint node must be present');
  const end = code.indexOf(endMarker, start);
  assert.ok(end > start, 'preview hint must be mounted into the panel body');
  return code.slice(start, end + endMarker.length);
}

test('conditional-format match-count hint is a persistent polite status region', () => {
  const setup = hintSetup();
  assert.match(setup, /previewHeading\.setAttribute\('role', 'status'\)/);
  assert.match(setup, /previewHeading\.setAttribute\('aria-live', 'polite'\)/);
  assert.match(setup, /previewHeading\.setAttribute\('aria-atomic', 'true'\)/);
  assert.doesNotMatch(setup, /aria-live['"],\s*['"]off/);
});

test('exactly one role and one aria-live are configured for the preview hint', () => {
  const setup = hintSetup();
  assert.equal((setup.match(/setAttribute\('role',\s*'status'\)/g) || []).length, 1);
  assert.equal((setup.match(/setAttribute\('aria-live',\s*'polite'\)/g) || []).length, 1);
});

test('the dynamic match count is written into the announced node with a stale guard', () => {
  const code = source();
  assert.ok(code.includes('buildConditionalPreview(grid, rule)'), 'count is derived from the live preview');
  assert.ok(
    code.includes("const matchText = `${result.matched} matching cell${result.matched === 1 ? '' : 's'} in the preview range.`;"),
    'count copy is prepared from the matched-cell result',
  );
  assert.ok(
    code.includes('if (previewHeading.textContent !== matchText) previewHeading.textContent = matchText;'),
    'identical repaints do not re-announce stale text',
  );
  assert.doesNotMatch(code, /previewHeading\.textContent\s*=\s*`\$\{result\.matched\}/, 'no unguarded direct write remains');
});
