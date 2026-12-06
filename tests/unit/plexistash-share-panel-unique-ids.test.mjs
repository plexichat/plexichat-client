/**
 * A11y regression: the PlexiStash share panel's combobox points aria-controls
 * at its result listbox. Fixed ids made two mounted panels share one target,
 * so the second input announced/controlled the first panel's listbox. Every
 * id now derives from the panel's instance key. Scalar/attribute assertions
 * only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sharePanelIds } from '../../src/js/suite/apps/plexistash/share-panel-ids.js';

const workspaceSrc = readFileSync(
  new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
  'utf8',
);

test('distinct share-panel instances get distinct ids for every reference', () => {
  const a = sharePanelIds(1);
  const b = sharePanelIds(2);
  for (const field of ['title', 'search', 'error', 'results']) {
    assert.equal(typeof a[field], 'string', `${field} is a scalar string`);
    assert.notEqual(a[field], b[field], `${field} differs between instances`);
  }
  assert.equal(a.results, 'plexistash-share-1-results', 'result id encodes the key');
  assert.equal(b.search, 'plexistash-share-2-search', 'search id encodes the key');
});

test('ids are stable per key and unsafe keys are sanitized', () => {
  const again = sharePanelIds(7);
  assert.equal(again.title, sharePanelIds(7).title, 'title is stable');
  assert.equal(again.search, sharePanelIds(7).search, 'search is stable');
  assert.equal(again.error, sharePanelIds(7).error, 'error is stable');
  assert.equal(again.results, sharePanelIds(7).results, 'results is stable');
  assert.equal(sharePanelIds('a b:c').search, 'plexistash-share-a_b_c-search', 'unsafe chars escaped');
  assert.equal(sharePanelIds('').results, 'plexistash-share-0-results', 'empty key falls back');
});

test('the share panel wires all ARIA references to the instance-scoped ids', () => {
  assert.ok(workspaceSrc.includes('searchInput.id = ids.search;'), 'search uses its instance id');
  assert.ok(workspaceSrc.includes('searchError.id = ids.error;'), 'error uses its instance id');
  assert.ok(workspaceSrc.includes('resultsEl.id = ids.results;'), 'listbox uses its instance id');
  assert.ok(
    workspaceSrc.includes("searchInput.setAttribute('aria-controls', ids.results);"),
    'aria-controls targets the instance-scoped listbox',
  );
  assert.ok(
    workspaceSrc.includes('clearFieldError(ids.search, ids.error);'),
    'validation clearing targets the same instance',
  );
  assert.ok(
    workspaceSrc.includes('const ids = sharePanelIds(instanceKey);'),
    'ids are derived from the instance key',
  );
});
