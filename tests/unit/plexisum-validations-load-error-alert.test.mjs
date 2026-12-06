/**
 * UX-N38 regression: the PlexiSum Validations panel loads a sheet's rules with
 * an async listSumValidations() call. When that call fails, panels-formatting.js
 * replaces the list with a div.plexisum-panel-error carrying the failure copy.
 * That node used to be purely visual (no live region), so assistive tech never
 * learned the load had failed. Scalar / attribute assertions only; no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}
function validationsErrorBlock() {
  const match = source().match(
    /const errorEl = document\.createElement\('div'\);[\s\S]*?Could not load validations/,
  );
  assert.ok(match, 'panels-formatting.js must create the validations-load error node');
  return match[0];
}

test('validations-panel load failure is announced as an alert', () => {
  const block = validationsErrorBlock();
  assert.match(
    block,
    /setAttribute\(\s*['"]role['"]\s*,\s*['"]alert['"]\s*\)/,
    'the failed validations load must carry role=alert',
  );
  assert.match(
    block,
    /setAttribute\(\s*['"]aria-live['"]\s*,\s*['"]assertive['"]\s*\)/,
    'the failed validations load must carry aria-live=assertive',
  );
});

test('failed validations load writes inline into the announced element', () => {
  assert.match(
    source(),
    /errorEl\.textContent\s*=\s*result\.error\.message \|\| 'Could not load validations'/,
    'the async result.error branch must populate the announced inline node',
  );
});

test('exactly one live region is added to the validations error node', () => {
  const block = validationsErrorBlock();
  assert.equal((block.match(/setAttribute\(\s*['"]role['"]/g) || []).length, 1);
  assert.equal((block.match(/setAttribute\(\s*['"]aria-live['"]/g) || []).length, 1);
});
