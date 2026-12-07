/**
 * A11Y regression: the PlexiScribe revision-history filter's "no results"
 * message used to be an aria-live paragraph created inside renderList() on
 * every keystroke. The node and its text appeared in the same tick, so screen
 * readers never observed a stable region, while the sibling preview region
 * stayed mounted. The status now lives in one region created when the panel
 * opens; renderList() only writes its text. Plain node stub + scalar/source
 * assertions -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { syncHistoryEmptyStatus } from '../../src/js/plexiscribe/history-ui.js';

const source = await readFile(new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url), 'utf8');

function stubRegion() {
  const attrs = new Map();
  return {
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
  };
}

test('the filter status region is built once, mounted, and never rebuilt per keystroke', () => {
  const createIdx = source.indexOf("emptyStatus.className = 'plexiscribe-history-empty-live pcx-sr-only'");
  assert.notEqual(createIdx, -1, 'a dedicated status region is created');
  const renderIdx = source.indexOf('function renderList(query)');
  assert.ok(createIdx < renderIdx, 'the region exists before any render pass');

  const mountIdx = source.indexOf('panel.appendChild(emptyStatus);', createIdx);
  assert.ok(mountIdx > createIdx, 'the region is mounted on the panel');
  const block = source.slice(createIdx, mountIdx);
  assert.match(block, /setAttribute\('role',\s*'status'\)/, 'status role is set at creation');
  assert.match(block, /setAttribute\('aria-live',\s*'polite'\)/, 'region is polite');
  assert.match(block, /setAttribute\('aria-atomic',\s*'true'\)/, 'whole message is atomic');
  assert.match(block, /emptyStatus\.textContent = '';/, 'region starts empty');

  assert.match(source, /document\.body\.appendChild\(panel\);\s*\n\s*renderList\(''\);/,
    'the panel is mounted before the first status write');

  const renderBlock = source.slice(renderIdx, source.indexOf('visible.forEach', renderIdx));
  assert.match(renderBlock, /syncHistoryEmptyStatus\(emptyStatus, emptyMessage\)/,
    'each render only writes text into the retained region');
  assert.doesNotMatch(renderBlock, /setAttribute\('aria-live'/,
    'no live-region semantics are (re)applied while rendering');
  assert.doesNotMatch(renderBlock, /createElement\('p'\)[\s\S]*aria-live/,
    'the per-render empty paragraph is visual-only');
  assert.match(renderBlock, /'No versions match that filter\.'/, 'filtered-empty copy is preserved');
  assert.match(renderBlock, /'No saved revisions yet\. Edits are recorded as you type\.'/,
    'never-filtered copy is preserved');
});

test('syncHistoryEmptyStatus writes only the retained node text', () => {
  const region = stubRegion();
  assert.equal(syncHistoryEmptyStatus(null, 'No versions match that filter.'), false,
    'no region is a no-op');
  assert.equal(syncHistoryEmptyStatus(region, 'No versions match that filter.'), true);
  assert.equal(region.textContent, 'No versions match that filter.', 'outcome text is written');
  assert.equal(region.attrs.size, 0, 'live semantics are set once at creation, not per update');

  const written = region.textContent;
  syncHistoryEmptyStatus(region, written);
  assert.equal(region.textContent, written, 'identical copy is not rewritten');

  assert.equal(syncHistoryEmptyStatus(region, ''), true);
  assert.equal(region.textContent, '', 'region is cleared when results return');
});
