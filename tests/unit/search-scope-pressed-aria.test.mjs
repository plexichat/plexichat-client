/**
 * WCAG 4.1.2 regression for the message-search scope segmented control.
 *
 * The three `.scope-btn` chips ("This channel", "This server", "Everywhere")
 * mirrored their selected value only into the visual `.active` class. Screen
 * readers got no aria-pressed and no way to know which scope was selected, and
 * the value went stale on modal reopen. Scalar/attribute assertions only:
 * mock setAttribute objects and source strings -- no happy-dom DOM deep-diff
 * (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setScopePressed } from '../../src/js/modules/messages/search-scope-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setScopePressed writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setScopePressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setScopePressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setScopePressed tolerates a missing button', () => {
  assert.equal(setScopePressed(null, true), 'true');
  assert.equal(setScopePressed(undefined, false), 'false');
});

test('the three scope chips declare an initial aria-pressed at creation', () => {
  const src = readFileSync(new URL('../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8');
  const chips = src.split('\n').flatMap((line) => line.match(/<button class="scope-btn[^>]*>[^<]*<\/button>/g) || []);
  assert.equal(chips.length, 3, 'expected three scope chips');
  const channel = chips.find((c) => c.includes('data-scope="channel"'));
  const server = chips.find((c) => c.includes('data-scope="server"'));
  const global = chips.find((c) => c.includes('data-scope="global"'));
  assert.ok(channel.includes('class="scope-btn active"') && channel.includes('aria-pressed="true"'), 'selected channel chip');
  assert.ok(server.includes('class="scope-btn"') && server.includes('aria-pressed="false"'), 'unselected server chip');
  assert.ok(global.includes('class="scope-btn"') && global.includes('aria-pressed="false"'), 'unselected global chip');
});

test('every visual scope state change keeps aria-pressed in sync', () => {
  const src = readFileSync(new URL('../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8');
  assert.equal(src.includes("import { setScopePressed } from './search-scope-aria.js';"), true, 'helper imported');
  assert.equal((src.match(/setScopePressed\(/g) || []).length, 4, 'four sync calls (2 click, 2 reopen)');
  assert.equal(/classList\.remove\("active"\);\s*setScopePressed\(b, false\);/.test(src), true, 'deactivate syncs false');
  assert.equal(/classList\.add\("active"\);\s*setScopePressed\(btn, true\);/.test(src), true, 'click syncs true');
  assert.equal(/classList\.add\("active"\);\s*setScopePressed\(defaultScopeBtn, true\);/.test(src), true, 'reopen syncs true');
});
