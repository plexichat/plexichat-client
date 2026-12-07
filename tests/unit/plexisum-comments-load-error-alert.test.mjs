/**
 * UX-N22 regression: the PlexiSum Comments panel loads a cell's comments with
 * an async listSumComments() call. When that call fails, panels-views.js
 * replaces the list with a div.plexisum-panel-error carrying the failure copy.
 * That node used to be purely visual (no live region), so assistive tech never
 * learned the load had failed. Scalar / attribute assertions only; no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}
function commentsErrorBlock() {
  const match = source().match(
    /const errorEl = document\.createElement\('div'\);[\s\S]*?Could not load comments/,
  );
  assert.ok(match, 'panels-views.js must create the comments-load error node');
  return match[0];
}

test('comments-panel load failure is announced as an alert', () => {
  const block = commentsErrorBlock();
  assert.match(
    block,
    /setAttribute\(\s*['"]role['"]\s*,\s*['"]alert['"]\s*\)/,
    'the failed comments load must carry role=alert',
  );
  assert.match(
    block,
    /setAttribute\(\s*['"]aria-live['"]\s*,\s*['"]assertive['"]\s*\)/,
    'the failed comments load must carry aria-live=assertive',
  );
});

test('failed comments load writes inline into the announced element', () => {
  assert.match(
    source(),
    /errorEl\.textContent\s*=\s*result\.error\.message \|\| 'Could not load comments'/,
    'the async result.error branch must populate the announced inline node',
  );
});

test('exactly one live region is added to the comments error node', () => {
  const block = commentsErrorBlock();
  assert.equal((block.match(/setAttribute\(\s*['"]role['"]/g) || []).length, 1);
  assert.equal((block.match(/setAttribute\(\s*['"]aria-live['"]/g) || []).length, 1);
});
